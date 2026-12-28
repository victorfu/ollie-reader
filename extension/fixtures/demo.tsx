import { useRef, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { Panel, useView } from '../src/englishBuddy/Panel'
import { turns, clock } from '../src/englishBuddy/turns'
import { m } from '../src/i18n/messages/buddy'
import { rates } from '../src/englishBuddy/cost'
import { samples } from './questions'
import { replay } from './replay'

function Demo() {
  const [index, select] = useState(0)
  const [playing, setPlaying] = useState(false)
  const ctx = useRef<AudioContext>(undefined)
  const ui = useView()
  const accept = useRef(turns(rates.model, ui.update))
  function stop() {
    void ctx.current?.close()
    ctx.current = undefined
    setPlaying(false)
    ui.state('idle')
  }
  async function play() {
    const audio = ctx.current ??= new AudioContext()
    setPlaying(true)
    ui.state('listening')
    ui.update({ kind: 'previous' })
    try {
      await audio.resume()
      const data = await fetch('/audio/' + index + '.wav')
      const buffer = await audio.decodeAudioData(await data.arrayBuffer())
      if (ctx.current !== audio) return
      const node = audio.createBufferSource()
      node.buffer = buffer
      node.connect(audio.destination)
      node.onended = () => {
        if (ctx.current !== audio) return
        setPlaying(false)
        replay(index, String(clock()), accept.current)
        select((index + 1) % samples.length)
      }
      node.start()
    } catch { if (ctx.current === audio) { stop(); ui.state('error', 'sound') } }
  }
  return <div className="demo">
    <Panel view={ui.view} stop={stop} demo={m.demo}/>
    <button disabled={playing} onClick={play}>{m.play} · {index + 1}</button>
  </div>
}
createRoot(document.getElementById('root')!).render(<Demo/>)
