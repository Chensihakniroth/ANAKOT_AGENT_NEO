import { dictateAudio, type ResolvedOwner, transcribeAudio } from '@/anakot'
import { blobToDataUrl } from '@/app/session/hooks/use-prompt-actions/utils'
import { isUnroutedRestPath } from '@/lib/gateway-rpc'
import { assertOwnerSttEnabled } from '@/lib/stt-gate'
import { transcribeAudioClientDirect } from '@/lib/voice-client-direct'

/** The plain ladder for one clip: client-direct first (the profile's own STT provider, no gateway
 *  audio hop), the gateway relay when the provider is not client-callable. Same ladder as the main
 *  composer's `transcribeVoiceAudio`. No gate here — the caller checked the owner's switch. */
async function transcribePlain(audio: Blob, owner?: ResolvedOwner): Promise<string> {
  const direct = await transcribeAudioClientDirect(audio, owner)

  if (direct !== null) {
    return direct
  }

  return (await transcribeAudio(await blobToDataUrl(audio), audio.type, owner)).transcript
}

/**
 * One dictation clip → the text to insert. Goes through `/api/audio/dictation`, where the
 * backend applies the profile's dictionary, snippets and clean-up to the transcript and records
 * it in the dictation numbers. A runtime that predates that route (`isUnroutedRestPath`) keeps
 * the plain transcription the caller passed as *fallback*; a provider or transport failure
 * surfaces instead of silently dropping the clean-up. `owner` is the recording's owner, resolved
 * when its mic opened; its speech-to-text switch gates the take before anything is sent.
 */
export async function transcribeDictationAudio(
  audio: Blob,
  fallback: (audio: Blob, owner?: ResolvedOwner) => Promise<string>,
  owner?: ResolvedOwner
): Promise<string> {
  await assertOwnerSttEnabled(owner)

  try {
    return (await dictateAudio(await blobToDataUrl(audio), audio.type, owner)).transcript
  } catch (error) {
    if (!isUnroutedRestPath(error)) {
      throw error
    }

    return fallback(audio, owner)
  }
}

/** `transcribeDictationAudio` bound to a caller's own transcription, for a hook option that takes
 *  `(audio, owner) => Promise<string>` (the composer's `onTranscribeAudio`). */
export function dictationTranscriber(
  fallback: (audio: Blob, owner?: ResolvedOwner) => Promise<string>
): (audio: Blob, owner?: ResolvedOwner) => Promise<string> {
  return (audio, owner) => transcribeDictationAudio(audio, fallback, owner)
}

/** One dictation clip to text for a surface with no transcription of its own
 *  (a session tile, a plugin's text field): the dictation route, then the plain ladder. */
export function transcribeVoiceClip(audio: Blob, owner?: ResolvedOwner): Promise<string> {
  return transcribeDictationAudio(audio, transcribePlain, owner)
}
