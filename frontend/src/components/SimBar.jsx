import { Bone, Building, Clapperboard, Eye, Footprints, Hammer, Home, Layers, Orbit, Pause, PersonStanding, Sun, Tag, Zap, Sparkles } from 'lucide-react'
import { BUILD_STAGES, num } from '../lib/drawing'
import { fmtHour } from '../lib/sun'

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']
const VIEWS = [['iso', 'Iso'], ['top', 'Top'], ['front', 'Front'], ['back', 'Back'], ['left', 'Left'], ['right', 'Right']]

export default function SimBar({ settings, sim, setSim, hour, buildProgress, camera, setCamera, onSettings, showLabels, setShowLabels, multiLevel, onRecord, recording }) {
  const stageIdx = Math.min(BUILD_STAGES.length - 1, Math.floor(buildProgress * BUILD_STAGES.length))
  const shownHour = sim.sunPlaying ? hour : num(settings.time_of_day, 14)
  const building = sim.buildPlaying && buildProgress < 1
  return (
    <>
      <div className="glass-bar top">
        <div className="seg-dark">
          {VIEWS.map(([c, label]) => (
            <button key={c} className={camera === c ? 'on' : ''} onClick={() => setCamera(c)}>{label}</button>
          ))}
        </div>
        <span className="divider" />
        <button className={camera === 'tour' ? 'on live' : ''} onClick={() => setCamera('tour')} title="Cinematic orbit around the building"><Orbit size={15} /> Tour</button>
        <button className={camera === 'walkthrough' ? 'on live' : ''} onClick={() => setCamera('walkthrough')} title="Walk through the rooms at eye level"><Footprints size={15} /> Walkthrough</button>
        <button className={camera === 'walk' ? 'on' : ''} onClick={() => setCamera('walk')} title="Stand at the gate"><PersonStanding size={15} /></button>
      </div>

      {building && (
        <div className="build-hud">
          <div className="build-stage"><Hammer size={14} /> {BUILD_STAGES[stageIdx][1]}</div>
          <div className="build-steps">
            {BUILD_STAGES.map(([k, label], i) => <span key={k} className={i < stageIdx ? 'done' : i === stageIdx ? 'now' : ''} title={label} />)}
          </div>
        </div>
      )}

      <div className="glass-bar bottom">
        <div className="group">
          <button className={`round ${sim.sunPlaying ? 'on live' : ''}`} onClick={() => setSim({ sunPlaying: !sim.sunPlaying })} title="Animate the real sun path for your location">
            {sim.sunPlaying ? <Pause size={15} /> : <Sun size={15} />}
          </button>
          <div className="slider-wrap">
            <input type="range" min="4" max="22" step="0.25" value={shownHour}
              style={{ '--p': `${((shownHour - 4) / 18) * 100}%` }}
              onChange={(e) => { setSim({ sunPlaying: false }); onSettings({ time_of_day: +e.target.value }) }} />
          </div>
          <span className="mono">{fmtHour(shownHour)}</span>
          <select value={num(settings.month, 6)} onChange={(e) => onSettings({ month: +e.target.value })} title="Month: sun angle and season">
            {MONTHS.map((m, i) => <option key={m} value={i + 1}>{m}</option>)}
          </select>
        </div>

        <div className="group">
          <button className={building ? 'on live' : ''} onClick={() => setSim({ buildPlaying: true, buildNonce: sim.buildNonce + 1 })} title="Watch it being built, stage by stage">
            <Building size={15} /> Build
          </button>
          <select value={settings.weather || 'clear'} onChange={(e) => onSettings({ weather: e.target.value })} title="Weather">
            <option value="clear">Clear</option><option value="cloudy">Cloudy</option><option value="rain">Rain</option><option value="snow">Snow</option>
          </select>
          <select value={settings.season || 'auto'} onChange={(e) => onSettings({ season: e.target.value })} title="Season (tree colours)">
            <option value="auto">Auto season</option><option value="spring">Spring</option><option value="summer">Summer</option><option value="autumn">Autumn</option><option value="winter">Winter</option>
          </select>
        </div>

        <div className="group">
          <button className={`round ${settings.show_roof ? 'on' : ''}`} onClick={() => onSettings({ show_roof: !settings.show_roof })} title="Roof"><Home size={15} /></button>
          <button className={`round ${settings.show_structure ? 'on' : ''}`} onClick={() => onSettings({ show_structure: !settings.show_structure })} title="X-ray: columns, beams and footings"><Bone size={15} /></button>
          {multiLevel && <button className={`round ${sim.explode ? 'on' : ''}`} onClick={() => setSim({ explode: !sim.explode })} title="Separate the floors"><Layers size={15} /></button>}
          <button className={`round ${showLabels ? 'on' : ''}`} onClick={() => setShowLabels(!showLabels)} title="Room labels"><Tag size={15} /></button>
          <button className={`round ${sim.quality !== 'fast' ? 'on' : ''}`} onClick={() => setSim({ quality: sim.quality === 'fast' ? 'high' : 'fast' })} title={sim.quality === 'fast' ? 'Fast rendering (click for realistic)' : 'Realistic rendering (click for fast)'}>
            {sim.quality === 'fast' ? <Zap size={15} /> : <Sparkles size={15} />}
          </button>
          <button className={recording ? 'rec' : ''} disabled={recording} onClick={onRecord} title="Record a 12-second video tour">
            {recording ? <><span className="rec-dot" /> Recording</> : <><Clapperboard size={15} /> Video</>}
          </button>
        </div>
      </div>
      <div className="hint-3d"><Eye size={12} /> Click anything to select it, then tell the chat what to change</div>
    </>
  )
}
