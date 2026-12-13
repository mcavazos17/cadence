package expo.modules.audio

import org.junit.Assert.*
import org.junit.Test
import java.io.IOException
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import java.util.concurrent.atomic.AtomicInteger

class CadenceSessionCoreTest {
  private val start = 1_800_000_000_000L
  private fun grant(refresh: String = "refresh-a", session: String = "session-a") =
    CadenceGrant("https://fixture.invalid", session, "server-a", "owner", "library-a", refresh, start + 86_400_000)
  private fun token(access: String = "access-a", refresh: String = "refresh-a", expires: Long = start + 900_000) =
    CadenceAccess(grant(refresh), access, expires)
  private class Store : CadenceSessionStore {
    var value: CadenceStoredSession? = null
    val writes = mutableListOf<CadenceStoredSession>()
    var failWrite = -1
    override fun read() = value
    override fun write(value: CadenceStoredSession) {
      if (writes.size == failWrite) throw IOException("synthetic")
      writes.add(value)
      this.value = value
    }
  }
  private fun failure(action: () -> Unit): CadenceSessionFailure {
    try { action(); fail("Expected session failure") } catch (error: CadenceSessionFailure) { return error }
    throw AssertionError()
  }

  @Test fun localContentStripsOnlyTheKnownInternalProgressiveLoaderHeader() {
    assertTrue(cadenceLocalRequestHeaders(emptyMap()).isEmpty())
    assertTrue(cadenceLocalRequestHeaders(mapOf("Icy-MetaData" to "1")).isEmpty())
    assertTrue(cadenceLocalRequestHeaders(mapOf("icy-metadata" to "1")).isEmpty())
    for (headers in listOf(
      mapOf("Authorization" to "Bearer synthetic"), mapOf("Cookie" to "synthetic"),
      mapOf("Icy-MetaData" to "0"), mapOf("Icy-MetaData" to "1\r\nAuthorization: synthetic"),
      mapOf("Icy-MetaData" to "1", "authorization" to "synthetic"),
      mapOf("Icy-MetaData" to "1", "icy-metadata" to "1"), mapOf("Range" to "bytes=0-")
    )) assertEquals("invalid_source", failure { cadenceLocalRequestHeaders(headers) }.reason)
  }

  @Test fun queuedBindingRenewsWithoutChangingItsGeneration() {
    var clock = start
    val store = Store()
    var rotations = 0
    val core = CadenceSessionCore(store, {
      assertTrue(store.value!!.rotationPending)
      rotations++
      token("access-b", "refresh-b", clock + 900_000)
    }, { clock })
    core.install(grant(), token())
    val binding = core.bind(grant().origin, "access-a")
    clock += 901_000
    assertEquals("access-b", core.access(binding = binding).token)
    assertEquals(1, rotations)
    assertFalse(store.value!!.rotationPending)
    assertEquals("refresh-b", store.value!!.grant!!.refreshToken)
    core.check(binding)
    assertEquals(binding, core.bind(grant().origin, "access-a"))
  }

  @Test fun apiAndMediaRequestsSerializeOneRotationAndDeduplicateOld401() {
    val store = Store()
    val rotations = AtomicInteger()
    val entered = CountDownLatch(1)
    val release = CountDownLatch(1)
    val core = CadenceSessionCore(store, {
      rotations.incrementAndGet(); entered.countDown()
      check(release.await(3, TimeUnit.SECONDS))
      token("access-b", "refresh-b")
    }, { start })
    core.install(grant(), token())
    val pool = Executors.newFixedThreadPool(4)
    try {
      val pending = (1..4).map { pool.submit<CadenceAccess> { core.access("access-a") } }
      assertTrue(entered.await(3, TimeUnit.SECONDS))
      // Binding on the player/main thread remains nonblocking while refresh is in flight.
      core.bind(grant().origin, "access-a")
      release.countDown()
      pending.forEach { assertEquals("access-b", it.get(3, TimeUnit.SECONDS).token) }
      assertEquals(1, rotations.get())
    } finally { release.countDown(); pool.shutdownNow() }
  }

  @Test fun logoutInvalidatesOpenLeaseBeforeBlockedRefreshFinishes() {
    val store = Store()
    val entered = CountDownLatch(1)
    val release = CountDownLatch(1)
    val core = CadenceSessionCore(store, {
      entered.countDown(); check(release.await(3, TimeUnit.SECONDS)); token("access-b", "refresh-b")
    }, { start })
    core.install(grant(), token())
    val binding = core.bind(grant().origin, "access-a")
    val pool = Executors.newFixedThreadPool(2)
    try {
      val pending = pool.submit<CadenceSessionFailure> { failure { core.access("access-a") } }
      assertTrue(entered.await(3, TimeUnit.SECONDS))
      val clear = pool.submit { core.clear() }
      val deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(2)
      while (System.nanoTime() < deadline) {
        try { core.check(binding); Thread.yield() } catch (_: CadenceSessionFailure) { break }
      }
      assertEquals("superseded", failure { core.check(binding) }.reason)
      release.countDown()
      assertEquals("superseded", pending.get(3, TimeUnit.SECONDS).reason)
      clear.get(3, TimeUnit.SECONDS)
      assertNull(store.value!!.grant)
      assertNull(core.snapshot().second)
    } finally { release.countDown(); pool.shutdownNow() }
  }

  @Test fun pendingMarkerSurvivesAmbiguousResponseAndBlocksReplayAfterRestart() {
    val store = Store()
    val core = CadenceSessionCore(store, { throw IOException("lost rotating response") }, { start })
    core.install(grant(), token())
    failure { core.access("access-a") }
    assertTrue(store.value!!.rotationPending)
    var replays = 0
    val restarted = CadenceSessionCore(store, { replays++; token() }, { start })
    assertEquals("refresh_uncertain", failure { restarted.access() }.reason)
    assertEquals(0, replays)
  }

  @Test fun pendingCommitFailureSendsNothingAndExposesNoCredential() {
    val store = Store()
    var requests = 0
    val core = CadenceSessionCore(store, { requests++; token() }, { start })
    core.install(grant(), token())
    store.failWrite = store.writes.size
    assertEquals("storage", failure { core.access("access-a") }.reason)
    assertEquals(0, requests)
    assertEquals("storage", failure { core.access() }.reason)
  }

  @Test fun rotatedCommitFailureLeavesPendingStateAndNoSuccess() {
    val store = Store()
    val core = CadenceSessionCore(store, { token("access-b", "refresh-b") }, { start })
    core.install(grant(), token())
    store.failWrite = store.writes.size + 1
    assertEquals("refresh_uncertain", failure { core.access("access-a") }.reason)
    assertEquals(grant().scope(), core.currentScope())
    assertTrue(store.value!!.rotationPending)
    val restarted = CadenceSessionCore(store, { fail("Must not replay"); token() }, { start })
    assertEquals("refresh_uncertain", failure { restarted.access() }.reason)
  }

  @Test fun malformedResponseAndFailedReapprovalRemainQuarantinedUntilExplicitReplacement() {
    val store = Store()
    var requests = 0
    val core = CadenceSessionCore(store, { requests++; throw CadenceSessionFailure("invalid_response") }, { start })
    val old = grant().scope()
    val replacement = token("approved-access").copy(grant = grant("approved-refresh", "approved-session"))
    core.install(grant(), token())
    assertEquals("superseded", failure { core.reapprove(old, replacement) }.reason)
    assertEquals("refresh_uncertain", failure { core.access("access-a") }.reason)
    assertEquals("identity_changed", failure { core.reapprove(old, replacement.copy(grant = replacement.grant.copy(libraryId = "other"))) }.reason)
    assertEquals("identity_changed", failure { core.reapprove(old, token()) }.reason)
    assertEquals("superseded", failure { core.reapprove(old.copy(sessionId = "other"), replacement) }.reason)
    store.failWrite = store.writes.size
    assertEquals("storage", failure { core.reapprove(old, replacement) }.reason)
    core.checkScope(old)
    assertEquals("refresh_uncertain", failure { core.access() }.reason)
    assertTrue(store.value!!.rotationPending)
    assertEquals(1, requests)
    store.failWrite = -1
    core.reapprove(old, replacement)
    assertEquals(replacement, core.access())
    assertEquals(replacement.grant.scope(), core.currentScope())
    assertEquals(replacement.grant, store.value!!.grant)
    assertEquals("superseded", failure { core.reapprove(old, replacement) }.reason)
    failure { core.checkScope(old) }
    failure { core.bind(old.origin, "access-a") }
    assertEquals(1, requests)
  }

  @Test fun clearDuringReapprovalWinsAndAnOlderApprovalCannotReplaceANewerAccount() {
    val durable = Store().apply { value = CadenceStoredSession(grant(), true) }
    val writing = CountDownLatch(1)
    val releaseWrite = CountDownLatch(1)
    val clearing = CountDownLatch(1)
    val approved = token("approved").copy(grant = grant("new-refresh", "new-session"))
    val store = object : CadenceSessionStore {
      override fun read() = durable.read()
      override fun write(value: CadenceStoredSession) {
        if (value.grant == approved.grant) { writing.countDown(); check(releaseWrite.await(3, TimeUnit.SECONDS)) }
        durable.write(value)
      }
    }
    val core = CadenceSessionCore(store, { error("Unexpected rotation") }, { start }, { clearing.countDown() })
    val old = grant().scope()
    val pool = Executors.newFixedThreadPool(2)
    try {
      val approval = pool.submit<CadenceSessionFailure> { failure { core.reapprove(old, approved) } }
      assertTrue(writing.await(3, TimeUnit.SECONDS))
      val clear = pool.submit { core.clear() }
      assertTrue(clearing.await(3, TimeUnit.SECONDS))
      releaseWrite.countDown()
      assertEquals("superseded", approval.get(3, TimeUnit.SECONDS).reason)
      clear.get(3, TimeUnit.SECONDS)
      assertNull(durable.value!!.grant)
      assertNull(core.currentScope())
      val other = grant("other-refresh", "other-session").copy(principalId = "other-account")
      core.install(other)
      assertEquals("superseded", failure { core.reapprove(old, approved) }.reason)
      assertEquals(other, durable.value!!.grant)
      assertEquals(other.scope(), core.currentScope())
    } finally { releaseWrite.countDown(); pool.shutdownNow() }
  }

  @Test fun changedIdentityAndRevocationInvalidateLeasesWithoutFallback() {
    for (response in listOf<(CadenceGrant) -> CadenceAccess>(
      { token("access-b", "refresh-b").copy(grant = grant().copy(serverId = "server-b")) },
      { throw CadenceSessionFailure("access_denied", 403) }
    )) {
      val core = CadenceSessionCore(Store(), response, { start })
      core.install(grant(), token())
      val binding = core.bind(grant().origin, "access-a")
      failure { core.access("access-a") }
      assertEquals("superseded", failure { core.check(binding) }.reason)
      failure { core.access() }
    }
  }

  @Test fun sourceCannotCrossOriginOrAdoptReplacementSession() {
    val core = CadenceSessionCore(Store(), { token() }, { start })
    core.install(grant(), token())
    failure { core.bind("https://other.invalid", "access-a") }
    failure { core.bind(grant().origin, "arbitrary-token") }
    val binding = core.bind(grant().origin, "access-a")
    core.clear()
    val replacement = token("access-other", "refresh-other").copy(grant = grant("refresh-other", "session-b"))
    core.install(replacement.grant, replacement)
    failure { core.access(binding = binding) }
    failure { core.bind(grant().origin, "access-a") }
  }

  @Test fun restartReadsRefreshOnlyAndCommittedLogoutTombstoneBlocksMigration() {
    val store = Store()
    val first = CadenceSessionCore(store, { token() }, { start })
    assertFalse(first.snapshot().first)
    first.install(grant(), token())
    val restarted = CadenceSessionCore(store, { token("access-b", "refresh-b") }, { start })
    assertEquals("refresh-a", restarted.snapshot().second!!.refreshToken)
    failure { restarted.bind(grant().origin, "access-a") }
    assertEquals("access-b", restarted.access().token)
    restarted.clear()
    val afterLogout = CadenceSessionCore(store, { fail("No refresh after logout"); token() }, { start })
    assertTrue(afterLogout.snapshot().first)
    assertNull(afterLogout.snapshot().second)
  }

  @Test fun offlineIdentitySurvivesAmbiguousRenewalButNotConfirmedDenialOrLogout() {
    val store = Store()
    val core = CadenceSessionCore(store, { throw IOException("ambiguous transport") }, { start })
    core.install(grant(), token())
    val scope = core.currentScope()!!
    failure { core.access("access-a") }
    core.checkScope(scope)
    val restarted = CadenceSessionCore(store, { fail("Pending refresh must not replay"); token() }, { start })
    assertEquals(scope, restarted.currentScope())
    restarted.checkScope(scope)
    restarted.clear()
    failure { restarted.checkScope(scope) }
    val denied = CadenceSessionCore(Store(), { throw CadenceSessionFailure("access_denied", 403) }, { start })
    denied.install(grant(), token())
    failure { denied.access("access-a") }
    assertNull(denied.currentScope())
    failure { denied.checkScope(scope) }
  }

  @Test fun anOlderClearCannotTombstoneOrExposeTheScopeOfANewerInstall() {
    val store = Store()
    val clearEntered = CountDownLatch(1)
    val releaseClear = CountDownLatch(1)
    val core = CadenceSessionCore(store, { token() }, { start }, {
      clearEntered.countDown(); check(releaseClear.await(3, TimeUnit.SECONDS))
    })
    core.install(grant(), token())
    val oldScope = core.currentScope()!!
    val pool = Executors.newSingleThreadExecutor()
    try {
      val clearing = pool.submit<CadenceSessionFailure> { failure { core.clear() } }
      assertTrue(clearEntered.await(3, TimeUnit.SECONDS))
      val replacement = token("new-access", "new-refresh").copy(grant = grant("new-refresh", "new-session"))
      core.install(replacement.grant, replacement)
      releaseClear.countDown()
      assertEquals("superseded", clearing.get(3, TimeUnit.SECONDS).reason)
      assertEquals(replacement.grant, store.value!!.grant)
      assertEquals(replacement.grant.scope(), core.currentScope())
      core.bind(replacement.grant.origin, replacement.token)
      failure { core.checkScope(oldScope) }
    } finally { releaseClear.countDown(); pool.shutdownNow() }
  }

  @Test fun anInitialReadCannotRepublishScopeAfterClearStarted() {
    val persisted = Store().apply { value = CadenceStoredSession(grant()) }
    val readEntered = CountDownLatch(1)
    val releaseRead = CountDownLatch(1)
    val clearEntered = CountDownLatch(1)
    val releaseClear = CountDownLatch(1)
    val store = object : CadenceSessionStore {
      override fun read(): CadenceStoredSession? {
        readEntered.countDown(); check(releaseRead.await(3, TimeUnit.SECONDS)); return persisted.read()
      }
      override fun write(value: CadenceStoredSession) = persisted.write(value)
    }
    val core = CadenceSessionCore(store, { token() }, { start }, {
      clearEntered.countDown(); check(releaseClear.await(3, TimeUnit.SECONDS))
    })
    val pool = Executors.newFixedThreadPool(2)
    try {
      val reading = pool.submit<CadenceSessionFailure> { failure { core.currentScope() } }
      assertTrue(readEntered.await(3, TimeUnit.SECONDS))
      val clearing = pool.submit { core.clear() }
      assertTrue(clearEntered.await(3, TimeUnit.SECONDS))
      releaseRead.countDown()
      assertEquals("superseded", reading.get(3, TimeUnit.SECONDS).reason)
      failure { core.captureScope() }
      releaseClear.countDown(); clearing.get(3, TimeUnit.SECONDS)
      assertNull(persisted.value!!.grant)
      assertNull(core.currentScope())
    } finally { releaseRead.countDown(); releaseClear.countDown(); pool.shutdownNow() }
  }
}
