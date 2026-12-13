package expo.modules.audio

import java.io.IOException
import java.security.MessageDigest
import java.util.concurrent.atomic.AtomicLong

/** No Android/HTTP dependencies: every rotation and durable transition has one owner. */
internal data class CadenceGrant(
  val origin: String, val sessionId: String, val serverId: String, val principalId: String,
  val libraryId: String, val refreshToken: String, val refreshExpiresMs: Long
)
internal data class CadenceAccess(val grant: CadenceGrant, val token: String, val expiresMs: Long)
internal data class CadenceScope(val origin: String, val serverId: String, val principalId: String,
  val libraryId: String, val sessionId: String)
internal fun CadenceGrant.scope() = CadenceScope(origin, serverId, principalId, libraryId, sessionId)
internal data class CadenceStoredSession(val grant: CadenceGrant?, val rotationPending: Boolean = false)
internal interface CadenceSessionStore {
  fun read(): CadenceStoredSession?
  fun write(value: CadenceStoredSession)
}
internal class CadenceSessionFailure(val reason: String, val httpStatus: Int? = null) :
  IOException("Cadence native session unavailable.")
/** Media3's progressive loader adds this noncredential header even for content URIs.
 * Admit only its exact internal request, then strip all HTTP metadata before local IO.
 * The source factory separately rejects every application-provided header.
 */
internal fun cadenceLocalRequestHeaders(headers: Map<String, String>): Map<String, String> {
  if (headers.isNotEmpty() && (headers.size != 1 || headers.entries.single().let {
      !it.key.equals("Icy-MetaData", true) || it.value != "1"
    })) throw CadenceSessionFailure("invalid_source")
  return emptyMap()
}
internal data class CadenceSessionBinding(val generation: Long, val sessionId: String, val origin: String)

internal class CadenceSessionCore(
  private val store: CadenceSessionStore,
  private val rotate: (CadenceGrant) -> CadenceAccess,
  private val now: () -> Long = System::currentTimeMillis,
  private val beforeClearLock: () -> Unit = {}
) {
  private val lock = Any()
  private val generation = AtomicLong()
  private var loaded = false
  private var initialized = false
  private var grant: CadenceGrant? = null
  private var access: CadenceAccess? = null
  private var unavailable: CadenceSessionFailure? = null
  private val issued = LinkedHashSet<String>()
  private data class Published(val grant: CadenceGrant, val hashes: Set<String>, val generation: Long)
  private data class Scoped(val value: CadenceScope, val generation: Long)
  @Volatile private var published: Published? = null
  @Volatile private var offlineScope: Scoped? = null

  private fun hash(value: String): String {
    val bytes = MessageDigest.getInstance("SHA-256").digest(value.toByteArray(Charsets.UTF_8))
    val hex = "0123456789abcdef"
    return buildString(bytes.size * 2) {
      for (byte in bytes) {
        val unsigned = byte.toInt() and 255
        append(hex[unsigned ushr 4])
        append(hex[unsigned and 15])
      }
    }
  }

  private fun load() {
    if (loaded) return
    val expected = generation.get()
    loaded = true
    try {
      val saved = store.read()
      checkGeneration(expected)
      initialized = saved != null
      offlineScope = saved?.grant?.scope()?.let { Scoped(it, expected) }
      if (saved?.rotationPending == true) {
        unavailable = CadenceSessionFailure("refresh_uncertain", 401)
      } else {
        grant = saved?.grant
      }
    } catch (error: Exception) {
      if (error is CadenceSessionFailure && error.reason == "superseded") {
        loaded = false
        throw error
      }
      initialized = true
      unavailable = CadenceSessionFailure("storage")
    }
  }

  fun snapshot(): Pair<Boolean, CadenceGrant?> = synchronized(lock) {
    load()
    unavailable?.let { throw it }
    initialized to grant
  }

  /** Import is used once for an existing SecureStore grant, before any native refresh. */
  fun install(value: CadenceGrant, initialAccess: CadenceAccess? = null) {
    val expected = generation.incrementAndGet()
    published = null
    offlineScope = null
    synchronized(lock) {
      checkGeneration(expected)
      loaded = true
      persist(CadenceStoredSession(value))
      grant = value
      access = initialAccess
      issued.clear()
      initialAccess?.let { issued.add(hash(it.token)) }
      unavailable = null
      initialized = true
      checkGeneration(expected)
      published = Published(value, issued.toSet(), expected)
      offlineScope = Scoped(value.scope(), expected)
    }
  }

  /** Only an explicitly approved grant can replace this exact quarantined session. */
  fun reapprove(expected: CadenceScope, replacement: CadenceAccess) = synchronized(lock) {
    load()
    val previousGeneration = generation.get()
    checkScope(expected)
    if (unavailable?.reason != "refresh_uncertain") throw CadenceSessionFailure("superseded")
    val next = replacement.grant
    if (next.sessionId == expected.sessionId || next.scope().copy(sessionId = expected.sessionId) != expected)
      throw CadenceSessionFailure("identity_changed")
    if (next.refreshExpiresMs <= now() || replacement.expiresMs <= now()) throw CadenceSessionFailure("invalid_response")

    // A failed write must leave the old identity usable offline and its refresh quarantined.
    // clear/install invalidate the generation immediately and serialize their own durable writes after this one.
    try { store.write(CadenceStoredSession(next)) }
    catch (_: Exception) { checkGeneration(previousGeneration); throw CadenceSessionFailure("storage") }
    val nextGeneration = previousGeneration + 1
    if (!generation.compareAndSet(previousGeneration, nextGeneration)) throw CadenceSessionFailure("superseded")
    grant = next
    access = replacement
    issued.clear()
    issued.add(hash(replacement.token))
    unavailable = null
    published = Published(next, issued.toSet(), nextGeneration)
    offlineScope = Scoped(next.scope(), nextGeneration)
    checkGeneration(nextGeneration)
  }

  /** Invalidate leases immediately, even while a serialized refresh is waiting on HTTP. */
  fun clear(): CadenceAccess? {
    val expected = generation.incrementAndGet()
    published = null
    offlineScope = null
    beforeClearLock()
    return synchronized(lock) {
      checkGeneration(expected)
      val previous = access
      loaded = true
      initialized = true
      grant = null
      access = null
      issued.clear()
      published = null
      offlineScope = null
      persist(CadenceStoredSession(null)) // Durable tombstone prevents legacy-store resurrection.
      checkGeneration(expected)
      unavailable = null
      previous
    }
  }

  // MediaSource creation can run on main; it must never wait for a network refresh lock.
  fun bind(origin: String, bearer: String): CadenceSessionBinding {
    val value = published ?: throw CadenceSessionFailure("approval_required", 401)
    val current = value.grant
    if (current.origin != origin || !value.hashes.contains(hash(bearer))) {
      throw CadenceSessionFailure("approval_required", 401)
    }
    checkGeneration(value.generation)
    return CadenceSessionBinding(value.generation, current.sessionId, current.origin)
  }

  fun check(binding: CadenceSessionBinding) {
    checkGeneration(binding.generation)
  }

  fun currentScope(): CadenceScope? = synchronized(lock) {
    load()
    offlineScope?.takeIf { it.generation == generation.get() }?.value
  }
  fun captureScope(): CadenceScope = offlineScope?.takeIf { it.generation == generation.get() }?.value
    ?: throw CadenceSessionFailure("approval_required", 401)

  fun checkScope(expected: CadenceScope) {
    val current = offlineScope
    if (current?.value != expected || current.generation != generation.get()) throw CadenceSessionFailure("superseded", 401)
  }

  fun accessForScope(expected: CadenceScope, rejectedToken: String?): CadenceAccess = synchronized(lock) {
    load()
    checkScope(expected)
    access(rejectedToken, CadenceSessionBinding(generation.get(), expected.sessionId, expected.origin))
  }

  private fun checkGeneration(expected: Long) {
    if (generation.get() != expected) throw CadenceSessionFailure("superseded", 401)
  }

  private fun persist(value: CadenceStoredSession) {
    try {
      store.write(value)
    } catch (_: Exception) {
      access = null
      grant = null
      issued.clear()
      published = null
      offlineScope = null
      generation.incrementAndGet()
      unavailable = CadenceSessionFailure("storage")
      throw unavailable!!
    }
  }

  /** rejectedToken deduplicates simultaneous API/media 401s against an already-rotated token. */
  fun access(rejectedToken: String? = null, binding: CadenceSessionBinding? = null): CadenceAccess = synchronized(lock) {
    load()
    unavailable?.let { throw it }
    binding?.let { check(it) }
    val current = grant ?: throw CadenceSessionFailure("approval_required", 401)
    if (binding != null && (binding.origin != current.origin || binding.sessionId != current.sessionId)) {
      throw CadenceSessionFailure("superseded", 401)
    }
    val cached = access
    if (cached != null && cached.expiresMs > now() + 60_000 &&
      (rejectedToken == null || rejectedToken != cached.token)) return@synchronized cached
    if (current.refreshExpiresMs <= now()) {
      invalidate(CadenceSessionFailure("approval_required", 401))
    }
    val expected = generation.get()
    // A lost rotating response cannot be replayed safely. Persist before sending anything.
    persist(CadenceStoredSession(current, rotationPending = true))
    try {
      checkGeneration(expected)
      val next = rotate(current)
      checkGeneration(expected)
      if (next.grant.origin != current.origin || next.grant.sessionId != current.sessionId ||
        next.grant.serverId != current.serverId || next.grant.principalId != current.principalId ||
        next.grant.libraryId != current.libraryId || next.expiresMs <= now() ||
        next.grant.refreshExpiresMs <= now()) {
        throw CadenceSessionFailure("identity_changed", 401)
      }
      store.write(CadenceStoredSession(next.grant))
      checkGeneration(expected)
      grant = next.grant
      access = next
      issued.add(hash(next.token))
      while (issued.size > 64) issued.remove(issued.first())
      published = Published(next.grant, issued.toSet(), expected)
      next
    } catch (error: Exception) {
      // Keep the durable pending marker on transport/parse/commit ambiguity; never replay it.
      checkGeneration(expected)
      val retainedScope = offlineScope?.takeIf { it.generation == expected }?.value
      val denial = (error as? CadenceSessionFailure)?.takeIf {
        it.reason in listOf("approval_required", "access_denied", "identity_changed")
      }
      if (denial != null) {
        offlineScope = null
        persist(CadenceStoredSession(null))
      }
      grant = null
      access = null
      issued.clear()
      published = null
      val nextGeneration = expected + 1
      if (!generation.compareAndSet(expected, nextGeneration)) throw CadenceSessionFailure("superseded", 401)
      offlineScope = if (denial == null && retainedScope != null) Scoped(retainedScope, nextGeneration) else null
      unavailable = denial ?: CadenceSessionFailure("refresh_uncertain", 401)
      throw unavailable!!
    }
  }

  private fun invalidate(error: CadenceSessionFailure): Nothing {
    grant = null
    access = null
    issued.clear()
    published = null
    offlineScope = null
    generation.incrementAndGet()
    persist(CadenceStoredSession(null))
    unavailable = error
    throw error
  }
}
