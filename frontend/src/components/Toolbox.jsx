const GROUPS = [
  {
    name: 'Basics',
    tools: [
      ['select', '🖱️', 'Select & move'],
      ['pan', '✋', 'Pan'],
    ],
  },
  {
    name: 'Building',
    tools: [
      ['site', '📐', 'Plot / site'],
      ['room', '⬜', 'Room'],
      ['wall', '▬', 'Wall'],
      ['door', '🚪', 'Door'],
      ['window', '🪟', 'Window'],
      ['stair', '🪜', 'Stairs'],
    ],
  },
  {
    name: 'Garden',
    tools: [
      ['tree', '🌳', 'Tree'],
      ['shrub', '🌿', 'Shrub'],
      ['lawn', '🟩', 'Lawn'],
      ['garden_bed', '🌷', 'Flower bed'],
      ['hedge', '🥦', 'Hedge'],
      ['pool', '🏊', 'Pool'],
      ['path', '🧱', 'Path / patio'],
      ['fence', '🚧', 'Fence'],
    ],
  },
  {
    name: 'Furniture',
    tools: [
      ['furniture:bed', '🛏️', 'Bed'],
      ['furniture:sofa', '🛋️', 'Sofa'],
      ['furniture:table', '🍽️', 'Dining table'],
      ['furniture:desk', '🖥️', 'Desk'],
      ['furniture:wardrobe', '🚪', 'Wardrobe'],
      ['furniture:kitchen_counter', '🍳', 'Kitchen counter'],
      ['furniture:fridge', '🧊', 'Fridge'],
      ['furniture:toilet', '🚽', 'Toilet'],
      ['furniture:sink', '🚰', 'Sink'],
      ['furniture:shower', '🚿', 'Shower'],
      ['furniture:bathtub', '🛁', 'Bathtub'],
      ['furniture:car', '🚗', 'Car'],
      ['furniture:plant_pot', '🪴', 'Plant pot'],
    ],
  },
  {
    name: 'Notes',
    tools: [
      ['text', '🔤', 'Label'],
      ['dimension', '↔️', 'Measure'],
    ],
  },
]

const HINTS = {
  select: 'Click to select (Shift for many). Drag to move, handles to resize. Drag empty space to pan, scroll to zoom.',
  pan: 'Drag to move around. Scroll to zoom.',
  door: 'Click on a wall — the door snaps onto it.',
  window: 'Click on a wall — the window snaps onto it.',
  tree: 'Click to plant a tree.',
  shrub: 'Click to plant a shrub.',
  text: 'Click where the label should go.',
}

export default function Toolbox({ tool, setTool }) {
  const hint = HINTS[tool] || (tool.startsWith('furniture:') ? 'Click to place it. Rotate or resize in Properties, or ask the chat.' : 'Click and drag to draw. Hold Alt for angled lines.')
  return (
    <div className="toolbox">
      {GROUPS.map((g) => (
        <div key={g.name} className="tool-group">
          <div className="tool-group-name">{g.name}</div>
          <div className="tool-grid">
            {g.tools.map(([id, icon, label]) => (
              <button key={id} className={`tool ${tool === id ? 'active' : ''}`} title={label} onClick={() => setTool(id)}>
                <span className="tool-icon">{icon}</span>
                <span className="tool-label">{label}</span>
              </button>
            ))}
          </div>
        </div>
      ))}
      <div className="hint">💡 {hint}</div>
    </div>
  )
}
