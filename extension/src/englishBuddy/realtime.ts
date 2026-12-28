import { valid, type Secret } from './api'
import type { RealtimeEvent } from './turns'

interface Session {
  output_modalities?: string[]
  model?: string
  tools?: unknown[]
  audio?: { input?: { transcription?: unknown; turn_detection?: {
    type: string; create_response: boolean; interrupt_response: boolean; silence_duration_ms: number
  } } }
}

export function safeSession(session: Session, model: string, vad: number) {
  const input = session?.audio?.input
  const detection = input?.turn_detection
  return (session?.model === model || session?.model?.startsWith(model + '-20')) &&
    session.output_modalities?.join() === 'text' && !session.tools?.length && !input?.transcription &&
    detection?.type === 'server_vad' && detection.create_response && detection.interrupt_response &&
    detection.silence_duration_ms === vad
}

export async function connect(secret: Secret, track: MediaStreamTrack, signal: AbortSignal,
  onEvent: (event: RealtimeEvent) => void, fail: () => void) {
  signal.throwIfAborted()
  if (!valid(secret)) throw Error('expired')
  const pc = new RTCPeerConnection()
  const channel = pc.createDataChannel('oai-events', { ordered: true })
  const { sender } = pc.addTransceiver('audio', { direction: 'sendonly' })
  const ready = Promise.withResolvers<void>()
  const model = secret.model
  signal.addEventListener('abort', () => {
    channel.close()
    pc.close()
    ready.resolve()
  }, { once: true })
  const disconnect = () => { if (!signal.aborted) fail() }
  pc.onconnectionstatechange = () => {
    if (['failed', 'disconnected', 'closed'].includes(pc.connectionState)) disconnect()
  }
  channel.onclose = channel.onerror = disconnect
  channel.onmessage = e => {
    if (signal.aborted) return
    try {
      const event = JSON.parse(e.data)
      if (event.type === 'session.created' || event.type === 'session.updated') {
        const initial = event.type === 'session.created'
        if (!safeSession(event.session, model, initial ? 400 : __VAD__)) return disconnect()
        if (__SYNTHETIC__ && initial && __VAD__ !== 400) {
          channel.send(JSON.stringify({ type: 'session.update', session: { type: 'realtime', audio: {
            input: { turn_detection: { ...event.session.audio.input.turn_detection, silence_duration_ms: __VAD__ } },
          } } }))
        } else ready.resolve()
      } else onEvent(event)
    } catch { disconnect() }
  }
  const offer = await pc.createOffer()
  signal.throwIfAborted()
  await pc.setLocalDescription(offer)
  signal.throwIfAborted()
  const answer = await fetch('https://api.openai.com/v1/realtime/calls', {
    method: 'POST', credentials: 'omit', redirect: 'error', signal,
    headers: { Authorization: 'Bearer ' + secret.clientSecret, 'Content-Type': 'application/sdp' },
    body: offer.sdp,
  })
  signal.throwIfAborted()
  if (!answer.ok) throw Error(answer.status === 429 ? 'limit' : 'network')
  const sdp = await answer.text()
  signal.throwIfAborted()
  await pc.setRemoteDescription({ type: 'answer', sdp })
  await ready.promise
  signal.throwIfAborted()
  await sender.replaceTrack(track)
  signal.throwIfAborted()
}
