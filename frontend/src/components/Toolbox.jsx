import { Info } from 'lucide-react'
import { TOOL_ICONS } from './icons'

const GROUPS = [
  { name: 'Basics', tools: [['select', 'Select'], ['pan', 'Pan']] },
  { name: 'Building', tools: [['site', 'Plot'], ['room', 'Room'], ['wall', 'Wall'], ['door', 'Door'], ['window', 'Window'], ['stair', 'Stairs']] },
  { name: 'Garden', tools: [['tree', 'Tree'], ['shrub', 'Shrub'], ['lawn', 'Lawn'], ['garden_bed', 'Flower bed'], ['hedge', 'Hedge'], ['pool', 'Pool'], ['path', 'Path'], ['fence', 'Fence']] },
  {
    name: 'Furniture',
    tools: [
      ['furniture:bed', 'Bed'], ['furniture:sofa', 'Sofa'], ['furniture:armchair', 'Armchair'], ['furniture:table', 'Dining'],
      ['furniture:desk', 'Desk'], ['furniture:wardrobe', 'Wardrobe'], ['furniture:kitchen_counter', 'Counter'], ['furniture:fridge', 'Fridge'],
      ['furniture:toilet', 'Toilet'], ['furniture:shower', 'Shower'], ['furniture:bathtub', 'Bathtub'], ['furniture:floor_lamp', 'Lamp'],
      ['furniture:plant_pot', 'Plant'], ['furniture:car', 'Car'],
    ],
  },
  { name: 'Notes', tools: [['text', 'Label'], ['dimension', 'Measure']] },
]

const HINTS = {
  select: 'Click to select, Shift for many. Drag to move; use the handles to resize. Drag empty space to pan, scroll to zoom.',
  pan: 'Drag to move around. Scroll to zoom.',
  door: 'Click on a wall and the door snaps onto it.',
  window: 'Click on a wall and the window snaps onto it.',
  tree: 'Click to plant a tree.',
  shrub: 'Click to plant a shrub.',
  text: 'Click where the label should go.',
}

export default function Toolbox({ tool, setTool }) {
  const hint = HINTS[tool] || (tool.startsWith('furniture:') ? 'Click to place it. Rotate or resize it in Properties, or ask the chat.' : 'Click and drag to draw. Hold Alt for angled lines.')
  return (
    <div className="toolbox">
      {GROUPS.map((g) => (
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
        </section>
      ))}
      <div className="hint"><Info size={14} /> <span>{hint}</span></div>
    </div>
  )
}
