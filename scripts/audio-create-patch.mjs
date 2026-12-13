/** Maintainer tool: creates the reviewed exact-version patch specification from a pristine npm package. */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { resolve } from 'node:path';
import { sha256, applyReplacements } from './audio-patch.mjs';

const sourceRoot = process.argv[2];
if (!sourceRoot) throw new Error('Pass the path of a pristine expo-audio@58.0.12 package.');
const modulePath = 'android/src/main/java/expo/modules/audio/AudioModule.kt';
const playlistPath = 'android/src/main/java/expo/modules/audio/AudioPlaylist.kt';
const servicePath = 'android/src/main/java/expo/modules/audio/service/AudioControlsService.kt';
const previousSpec = JSON.parse(await readFile(resolve('patches/expo-audio-58.0.12.json'), 'utf8'));
const sessionBridge = `    Function("cadenceSessionVersion") { 1 }
    AsyncFunction("cadenceSessionRead") Coroutine { ->
      kotlinx.coroutines.withContext(Dispatchers.IO) { CadenceNativeSession.get(context).read() }
    }
    AsyncFunction("cadenceSessionInstall") Coroutine { origin: String, envelope: String ->
      kotlinx.coroutines.withContext(Dispatchers.IO) { CadenceNativeSession.get(context).install(origin, envelope) }
    }
    AsyncFunction("cadenceSessionReapprove") Coroutine { expected: String, envelope: String ->
      kotlinx.coroutines.withContext(Dispatchers.IO) { CadenceNativeSession.get(context).reapprove(expected, envelope) }
    }
    AsyncFunction("cadenceSessionImport") Coroutine { saved: String ->
      kotlinx.coroutines.withContext(Dispatchers.IO) { CadenceNativeSession.get(context).importSaved(saved) }
    }
    AsyncFunction("cadenceSessionAccess") Coroutine { rejected: String? ->
      kotlinx.coroutines.withContext(Dispatchers.IO) { CadenceNativeSession.get(context).access(rejected) }
    }
    AsyncFunction("cadenceSessionClear") Coroutine { ->
      kotlinx.coroutines.withContext(Dispatchers.IO) { CadenceNativeSession.get(context).clear() }
    }

`;
const initialPlaylistFactory = '          playlist.setMediaSourceCreator { source -> createMediaItem(source) }';
const progressivePlaylistFactory = `          playlist.setMediaSourceCreator { source ->
            source.uri?.let { uriString ->
              val uri = uriString.toUri()
              require(uri.scheme == "https" || uri.scheme == "content") { "Cadence playback requires HTTPS." }
              // Original-file proof only: no manifest subrequests or URI-only preload cache.
              val cadence = CadenceNativeSession.get(context)
              val factory = if (uri.scheme == "content") cadence.contentDataSourceFactory(uri, source.headers)
                else cadence.dataSourceFactory(uri, source.headers, httpClient)
              ProgressiveMediaSource.Factory(factory)
                .createMediaSource(MediaItem.fromUri(uri))
            }
          }`;
const files = [
  { path: modulePath, expected: '6613ccc5b2ed971ec6ff4fa65ccafc04cce95f88d6e21d88a12cd3d124b9a523', replacements: [
    // Cadence has no call/earpiece mode. Forward an explicit preference only:
    // the upstream false default calls setSpeakerphoneOn(true) on every startup.
    { before: '      updatePlaySoundThroughEarpiece(mode.shouldRouteThroughEarpiece ?: false)',
      after: '      mode.shouldRouteThroughEarpiece?.let { updatePlaySoundThroughEarpiece(it) }' },
    { before: '  private fun requestAudioFocus(): AudioFocusResult {',
      after: '  private fun requestAudioFocus(playable: Playable? = null): AudioFocusResult {' },
    { before: '    val focusResult = requestAudioFocus()\n    if (focusResult == AudioFocusResult.FAILED)',
      after: '    val focusResult = requestAudioFocus(playable)\n    if (focusResult == AudioFocusResult.FAILED)' },
    { before: '      audioFocusRequest = AudioFocusRequest.Builder(requestType).run {',
      after: `      val source = playable ?: allPlayables.firstOrNull { it.shouldResumeAfterFocus() }
      val contentType = if (source?.player?.audioAttributes?.contentType == AudioAttributes.CONTENT_TYPE_SPEECH)
        AudioAttributes.CONTENT_TYPE_SPEECH else AudioAttributes.CONTENT_TYPE_MUSIC
      audioFocusRequest = AudioFocusRequest.Builder(requestType).run {` },
    { before: '            .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)',
      after: '            .setUsage(AudioAttributes.USAGE_MEDIA)\n            .setContentType(contentType)' },
    { before: '          playlist.loopMode = loop', after: '          playlist.loopMode = loop\n          playlist.onCadencePause = { releaseAudioFocusIfUnused() }' },
    { before: '      Function("skipTo") { playlist: AudioPlaylist, index: Int ->', after: `      Function("cadenceSetRate") { playlist: AudioPlaylist, rate: Double ->
        runOnMain { playlist.cadenceSetRate(rate) }
      }
      Function("cadenceSetSkips") { playlist: AudioPlaylist, backward: Double, forward: Double ->
        runOnMain { playlist.cadenceControls.setSkips(backward, forward); playlist.cadenceUpdateOptions() }
      }
      Function("cadenceSkip") { playlist: AudioPlaylist, forward: Boolean ->
        runOnMain { playlist.cadenceControls.skip(forward) }
      }
      Function("cadenceSetRepeat") { playlist: AudioPlaylist, mode: String ->
        runOnMain { playlist.cadenceSetRepeat(mode) }
      }
      Function("cadenceSetShuffle") { playlist: AudioPlaylist, enabled: Boolean ->
        runOnMain { playlist.cadenceSetShuffle(enabled) }
      }
      Function("cadenceSetSleep") { playlist: AudioPlaylist, mode: String, seconds: Double?, endSeconds: Double? ->
        runOnMain { playlist.cadenceControls.setSleep(mode, seconds, endSeconds) }
      }
      Function("cadenceSetMediaKinds") { playlist: AudioPlaylist, kinds: List<String> ->
        runOnMain { playlist.cadenceSetMediaKinds(kinds) }
      }
      Function("cadenceSetPreferences") { playlist: AudioPlaylist, musicRate: Double, spokenRate: Double, backward: Double, forward: Double, repeat: String, shuffle: Boolean ->
        runOnMain { playlist.cadenceSetPreferences(musicRate, spokenRate, backward, forward, repeat, shuffle) }
      }
      Function("cadenceControlStatus") { playlist: AudioPlaylist ->
        runOnMain { playlist.cadenceControlStatus() }
      }
      Function("cadenceSetSources") { playlist: AudioPlaylist, sources: List<AudioSource>, index: Int, startMs: Double ->
        runOnMain { playlist.cadenceSetSources(sources, index, startMs) }
      }

      Function("skipTo") { playlist: AudioPlaylist, index: Int ->` },
    { before: '    OnCreate {', after: sessionBridge + '    OnCreate {' },
    { before: 'private val httpClient = OkHttpClient()', after: 'private val httpClient = OkHttpClient.Builder()\n    .followRedirects(false)\n    .followSslRedirects(false)\n    .build()' },
    { before: '            updateInterval,\n            DefaultDataSource.Factory(context)\n', after: '            updateInterval\n' },
    { before: `          playlist.setMediaItemCreator { source ->
            source.uri?.let { uriString ->
              val uri = uriString.toUri()
              when {
                isRawResource(uri) -> {
                  val file = getResourceName(uri, uriString)
                  MediaItem.fromUri(getRawResourceURI(file))
                }
                else -> MediaItem.fromUri(uri)
              }
            }
          }`, after: `          // Cadence: a per-source factory retains the item's Authorization header for ranges.
${progressivePlaylistFactory}` },
  ] },
  { path: playlistPath, expected: '804efa3d13ba5288e1e4285ef19b0c549a4b3a1b6d543fe7525a7d1af90c1330', replacements: [
    { before: '  private var previousMediaItemIndex = 0', after: `  private var previousMediaItemIndex = 0
  internal var onCadencePause: (() -> Unit)? = null
  internal val cadenceControls = CadencePlaybackControls(ref, { sendStatusUpdate() }, {
    isPaused = false
    intendedPlayingState = false
    ref.pause()
    onCadencePause?.invoke()
    sendStatusUpdate(mapOf("playing" to false))
  }, { setPlaybackRate(it) })
  private var cadenceKinds: List<String> = emptyList()
  private var cadencePreferencesReady = false
  private var cadenceMusicRate = 1.0
  private var cadenceSpokenRate = 1.0
  private var cadenceMusicRepeat = "off"
  private var cadenceMusicShuffle = false
  private fun cadenceSpoken() = cadenceKinds.getOrNull(currentTrackIndex)?.let { it != "music" } ?: false

  internal fun cadenceSetPreferences(musicRate: Double, spokenRate: Double, backward: Double, forward: Double, repeat: String, shuffle: Boolean) {
    require(listOf(musicRate, spokenRate).all { it.isFinite() && it in 0.5..2.0 }
      && repeat in listOf("off", "one", "all")) { "invalid_playback_preferences" }
    cadenceControls.setSkips(backward, forward)
    cadenceMusicRate = musicRate; cadenceSpokenRate = spokenRate
    cadenceMusicRepeat = repeat; cadenceMusicShuffle = shuffle
    cadencePreferencesReady = true
    cadenceUpdateOptions()
  }

  internal fun cadenceSetRate(rate: Double) {
    cadenceControls.setRate(rate)
    if (cadenceSpoken()) cadenceSpokenRate = rate else cadenceMusicRate = rate
  }
  internal fun cadenceSetRepeat(mode: String) {
    require(!cadenceSpoken()) { "invalid_playback_preferences" }
    cadenceControls.setRepeat(mode); cadenceMusicRepeat = mode
  }
  internal fun cadenceSetShuffle(enabled: Boolean) {
    require(!cadenceSpoken()) { "invalid_playback_preferences" }
    cadenceControls.setShuffle(enabled); cadenceMusicShuffle = enabled
  }

  fun cadenceControlStatus(): Map<String, Any?> = cadenceControls.status()

  internal fun cadenceSetMediaKinds(kinds: List<String>) {
    require(kinds.size <= 100 && kinds.all { it in listOf("music", "podcast", "audiobook") }) { "invalid_media_kinds" }
    cadenceKinds = kinds.toList()
    cadenceUpdateOptions()
  }

  internal fun cadenceSetSources(items: List<AudioSource>, index: Int, startMs: Double) {
    require(items.size in 1..100 && index in items.indices)
    require(startMs.isFinite() && startMs >= 0.0)
    val creator = checkNotNull(createMediaSourceForSource)
    val media = items.map { requireNotNull(creator(it)) }
    sources = items.toMutableList()
    ref.setMediaSources(media, index, startMs.toLong())
    ref.prepare()
  }

  internal fun cadenceUpdateOptions() {
    val spoken = cadenceSpoken()
    val contentType = if (spoken) androidx.media3.common.C.AUDIO_CONTENT_TYPE_SPEECH else androidx.media3.common.C.AUDIO_CONTENT_TYPE_MUSIC
    if (ref.audioAttributes.contentType != contentType) {
      // Expo owns focus for UI, notification and external controller requests.
      ref.setAudioAttributes(AudioAttributes.Builder().setUsage(androidx.media3.common.C.USAGE_MEDIA).setContentType(contentType).build(), false)
    }
    val options = AudioLockScreenOptions(showSeekForward = spoken, showSeekBackward = spoken,
      showNextTrack = !spoken, showPreviousTrack = !spoken,
      seekForwardIntervalSeconds = cadenceControls.skipForwardSeconds,
      seekBackwardIntervalSeconds = cadenceControls.skipBackwardSeconds)
    lockScreenOptions = options
    if (isActiveForLockScreen) serviceConnection.playbackServiceBinder?.service?.updateCadenceOptions(this, options)
    if (cadencePreferencesReady) {
      cadenceControls.setRate(if (spoken) cadenceSpokenRate else cadenceMusicRate)
      cadenceControls.setRepeat(if (spoken) "off" else cadenceMusicRepeat)
      cadenceControls.setShuffle(!spoken && cadenceMusicShuffle)
    }
  }` },
    { before: '  override fun onMediaItemChanged(mediaItem: MediaItem?, reason: Int) {', after: '  override fun onMediaItemChanged(mediaItem: MediaItem?, reason: Int) {\n    cadenceUpdateOptions()' },
    { before: '  fun clear() {', after: '  fun clear() {\n    cadenceControls.clearSleep()' },
    { before: '      "loop" to loopMode.value,', after: '      "loop" to loopMode.value,\n      "cadenceControls" to cadenceControlStatus(),' },
    { before: '  override fun releasePlayer() {', after: '  override fun releasePlayer() {\n    cadenceControls.close()\n    onCadencePause = null' },
    { before: 'import androidx.media3.exoplayer.source.DefaultMediaSourceFactory\nimport androidx.media3.datasource.DataSource', after: 'import androidx.media3.exoplayer.source.MediaSource\nimport androidx.media3.datasource.HttpDataSource' },
    { before: '  updateInterval: Double,\n  dataSourceFactory: DataSource.Factory', after: '  updateInterval: Double' },
    { before: '    .setMediaSourceFactory(DefaultMediaSourceFactory(context).setDataSourceFactory(dataSourceFactory))\n', after: '' },
    // Keep the default 15-second rewind within the active player's buffered samples.
    // The buffer dies with the player on logout or queue replacement.
    { before: '  player = ExoPlayer.Builder(context)\n', after: '  player = ExoPlayer.Builder(context)\n    .setLoadControl(androidx.media3.exoplayer.DefaultLoadControl.Builder().setBackBuffer(30_000, false).build())\n' },
    { before: 'createMediaItemForSource', after: 'createMediaSourceForSource', count: 5 },
    { before: 'setMediaItemCreator', after: 'setMediaSourceCreator' },
    { before: '((AudioSource) -> MediaItem?)?', after: '((AudioSource) -> MediaSource?)?' },
    { before: '(creator: (AudioSource) -> MediaItem?)', after: '(creator: (AudioSource) -> MediaSource?)' },
    { before: 'ref.addMediaItem(', after: 'ref.addMediaSource(', count: 3 },
    { before: '          "message" to error.message,\n          "code" to error.errorCode', after: `          "message" to "Native audio request failed.",
          "code" to error.errorCode,
          "httpStatus" to (generateSequence(error.cause) { it.cause }
            .filterIsInstance<HttpDataSource.InvalidResponseCodeException>()
            .firstOrNull()?.responseCode
            ?: generateSequence(error.cause) { it.cause }
              .filterIsInstance<CadenceSessionFailure>().firstOrNull()?.httpStatus)` },
  ] },
  { path: servicePath, replacements: [
    { before: '    val forwardMs = seekIntervalMs(options?.seekForwardIntervalSeconds)', after: '    fun forwardMs() = seekIntervalMs(currentOptions?.seekForwardIntervalSeconds ?: options?.seekForwardIntervalSeconds)' },
    { before: '    val backwardMs = seekIntervalMs(options?.seekBackwardIntervalSeconds)', after: '    fun backwardMs() = seekIntervalMs(currentOptions?.seekBackwardIntervalSeconds ?: options?.seekBackwardIntervalSeconds)' },
    { before: 'Long = forwardMs', after: 'Long = forwardMs()' },
    { before: 'Long = backwardMs', after: 'Long = backwardMs()' },
    { before: 'currentPosition + forwardMs)', after: 'currentPosition + forwardMs())' },
    { before: 'currentPosition - backwardMs)', after: 'currentPosition - backwardMs())' },
    { before: '  fun setPlayableMetadata(playable: LockScreenPlayable, metadata: Metadata?) {', after: `  /** Cadence changes skip buttons/intervals without recreating a live MediaSession. */
  fun updateCadenceOptions(playable: LockScreenPlayable, options: AudioLockScreenOptions) {
    if (playable != currentPlayable) return
    currentOptions = options
    updateSessionCustomLayout(playable.player.isPlaying)
    postOrStartForegroundNotification(startInForeground = false)
  }

  fun setPlayableMetadata(playable: LockScreenPlayable, metadata: Metadata?) {` },
  ] },
];

for (const file of files) {
  const source = await readFile(resolve(sourceRoot, file.path), 'utf8');
  // The service is newly included; its exact reviewed hash is pinned below.
  if (file.path === servicePath) file.expected = '81784e7bee485a6342df944cef20cae755d8f79fda8d8d20aca6ba5fffeb8608';
  if (sha256(source) !== file.expected) throw new Error(`Pristine source changed: ${file.path}`);
  file.originalSha256 = file.expected;
  delete file.expected;
  file.patchedSha256 = sha256(applyReplacements(source, file.replacements));
  const previous = previousSpec.files.find(candidate => candidate.path === file.path);
  if (previous?.patchedSha256 === file.patchedSha256 && previous.predecessors) file.predecessors = previous.predecessors;
  if (previous && previous.patchedSha256 !== file.patchedSha256) {
    const previousSource = applyReplacements(source, previous.replacements);
    const changed = file.replacements.filter(replacement =>
      !previous.replacements.some(old => old.before === replacement.before && old.after === replacement.after));
    const upgrade = changed.map(replacement => {
      const old = previous.replacements.find(candidate => candidate.before === replacement.before);
      return { ...replacement, before: old?.after ?? replacement.before };
    });
    if (sha256(applyReplacements(previousSource, upgrade)) !== file.patchedSha256) throw new Error('Native session patch upgrade does not reproduce pristine output.');
    file.predecessors = [{ sha256: previous.patchedSha256, replacements: upgrade },
      ...(previous.predecessors ?? []).map(p => ({ sha256: p.sha256, replacements: [...p.replacements, ...upgrade] }))];
  }
  if (file.path === modulePath && !file.predecessors) {
    const initialSource = applyReplacements(source, file.replacements).replace(progressivePlaylistFactory, initialPlaylistFactory);
    file.predecessors = [{ sha256: sha256(initialSource), replacements: [
      { before: initialPlaylistFactory, after: progressivePlaylistFactory },
    ] }];
  }
}
for (const name of ['CadenceSessionCore', 'CadenceNativeSession', 'CadenceSessionCoreTest',
  'CadenceSleepState', 'CadencePlaybackControls', 'CadencePlaybackControlsTest']) {
  const directory = name.startsWith('CadenceSession') || name === 'CadenceNativeSession' ? 'session' : 'playback';
  const sourcePath = `../src/${directory}/android/${name}.kt`;
  const content = await readFile(resolve('patches', sourcePath), 'utf8');
  const path = `android/src/${name.endsWith('Test') ? 'test' : 'main'}/java/expo/modules/audio/${name}.kt`;
  const previous = previousSpec.files.find(file => file.path === path);
  files.push({ path, sourcePath, patchedSha256: sha256(content),
    predecessorSha256: [...new Set([...(previous?.predecessorSha256 ?? []), ...(previous ? [previous.patchedSha256] : [])])] });
}
const target = resolve('patches/expo-audio-58.0.12.json');
await mkdir(resolve('patches'), { recursive: true });
await writeFile(target, JSON.stringify({ version: '58.0.12',
  upstream: 'https://github.com/expo/expo/pull/51745',
  source: 'https://registry.npmjs.org/expo-audio/-/expo-audio-58.0.12.tgz',
  purpose: 'Authenticated Android playlist sources, native session renewal, bounded controls and JS-independent chapter/deadline sleep with one media session.',
  files }, null, 2) + '\n');
process.stdout.write('Created exact-version audio patch specification.\n');
