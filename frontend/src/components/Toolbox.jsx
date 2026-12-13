import { useState } from 'react'
import { Info, Search } from 'lucide-react'
import { TOOL_ICONS } from './icons'

const GROUPS = [
  { name: 'Basics', tools: [['select', 'Select'], ['pan', 'Pan']] },
  { name: 'Building', tools: [['site', 'Plot'], ['room', 'Room'], ['wall', 'Wall'], ['door', 'Door'], ['window', 'Window'], ['stair', 'Stairs']] },
  { name: 'Structure', tools: [['column', 'Column'], ['beam', 'Beam'], ['footing', 'Footing']] },
  { name: 'Garden', tools: [['tree', 'Tree'], ['shrub', 'Shrub'], ['lawn', 'Lawn'], ['garden_bed', 'Flower bed'], ['hedge', 'Hedge'], ['pool', 'Pool'], ['path', 'Path'], ['fence', 'Fence']] },
  {
    name: 'Living & bedroom',
    tools: [
      ['furniture:sofa', 'Sofa'], ['furniture:armchair', 'Armchair'], ['furniture:coffee_table', 'Coffee table'], ['furniture:tv', 'TV'],
      ['furniture:rug', 'Rug'], ['furniture:bookshelf', 'Shelf'], ['furniture:floor_lamp', 'Lamp'], ['furniture:plant_pot', 'Plant'],
      ['furniture:bed', 'Bed'], ['furniture:nightstand', 'Nightstand'], ['furniture:wardrobe', 'Wardrobe'], ['furniture:dresser', 'Dresser'],
      ['furniture:desk', 'Desk'], ['furniture:chair', 'Chair'],
    ],
  },
  {
    name: 'Kitchen & bath',
    tools: [
      ['furniture:table', 'Dining'], ['furniture:kitchen_counter', 'Counter'], ['furniture:kitchen_island', 'Island'], ['furniture:stove', 'Stove'],
      ['furniture:fridge', 'Fridge'], ['furniture:sink', 'Sink'], ['furniture:washing_machine', 'Washer'], ['furniture:toilet', 'Toilet'],
      ['furniture:shower', 'Shower'], ['furniture:bathtub', 'Bathtub'], ['furniture:car', 'Car'],
    ],
  },
  { name: 'Notes', tools: [['text', 'Label'], ['dimension', 'Measure']] },
]

const HINTS = {
  select: 'Click to select; Shift/⌘ for many, or drag on empty space to box-select. Drag to move, handles to resize. Space-drag or two fingers to pan, scroll to zoom. Right-click for more.',
  pan: 'Drag to move around. Scroll to zoom.',
  door: 'Click on a wall and the door snaps onto it.',
  window: 'Click on a wall and the window snaps onto it.',
  tree: 'Click to plant a tree.',
  shrub: 'Click to plant a shrub.',
  text: 'Click where the label should go.',
  column: 'Click on a wall corner or wall; the column snaps onto it. Turn on Structure to see it.',
  footing: 'Click under a column to place a footing.',
  beam: 'Drag along a wall from column to column.',
}

export default function Toolbox({ tool, setTool, onAutoStructure }) {
  const [q, setQ] = useState('')
  const hint = HINTS[tool] || (tool.startsWith('furniture:') ? 'Click to place it. Rotate with R, resize in Properties, or ask the chat.' : 'Click and drag to draw. Hold Alt for angled lines.')
  const ql = q.trim().toLowerCase()
  const groups = GROUPS.map((g) => ({ ...g, tools: g.tools.filter(([id, label]) => !ql || label.toLowerCase().includes(ql) || id.includes(ql)) })).filter((g) => g.tools.length)
  return (
    <div className="toolbox">
      <div className="layer-search">
        <Search size={14} />
        <input placeholder="Find a component…" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      {groups.map((g) => (
        <section key={g.name} className="tool-group">
          <div className="eyebrow">{g.name}</div>
          <div className="tool-grid">
            {g.tools.map(([id, label]) => {
              const Icon = TOOL_ICONS[id]
              return (
                <button key={id} className={`tool ${tool === id ? 'active' : ''}`} title={label} onClick={() => setTool(id)}>
                  {Icon && <Icon size={18} strokeWidth={1.75} />}
                  <span>{label}</span>
                </button>
              )
            })}
          </div>
          {g.name === 'Structure' && (
            <button className="btn ai wide" onClick={onAutoStructure} title="Columns at every corner and junction, beams along the walls, footings below: instantly">
              Auto-place from walls
            </button>
          )}
        </section>
      ))}
      <div className="hint"><Info size={14} /> <span>{hint}</span></div>
    </div>
  )
}
