import {
  AppWindow, Archive, Armchair, Bath, BedDouble, Building2, Bus, Car, Church, ClipboardList, CookingPot, DoorOpen, Fence,
  Flower2, Footprints, Fuel, Hammer, Hand, Hospital, Lamp, LandPlot, Landmark, Minus, Monitor, MousePointer2, Pencil,
  Pill, Refrigerator, Ruler, Scale, School, ShoppingBag, ShowerHead, Siren, SlidersHorizontal, Sofa, Sprout, Square,
  Toilet, TrainFront, TreeDeciduous, Trees, Type, Utensils, UtensilsCrossed, Waves, Map as MapIcon, ChevronsUp, Leaf,
  Cylinder, RectangleHorizontal, SquareDashed, Flame, Tv, Library, Table2, Box, Boxes, Frame, ChefHat, WashingMachine, Layers, Droplet, Calculator, ShieldCheck,
} from 'lucide-react'

export const TOOL_ICONS = {
  select: MousePointer2, pan: Hand, site: LandPlot, room: Square, wall: Minus, door: DoorOpen, window: AppWindow, stair: ChevronsUp,
  tree: TreeDeciduous, shrub: Sprout, lawn: Leaf, garden_bed: Flower2, hedge: Trees, pool: Waves, path: Footprints, fence: Fence,
  'furniture:bed': BedDouble, 'furniture:sofa': Sofa, 'furniture:armchair': Armchair, 'furniture:table': UtensilsCrossed,
  'furniture:desk': Monitor, 'furniture:wardrobe': Archive, 'furniture:kitchen_counter': CookingPot, 'furniture:fridge': Refrigerator,
  'furniture:toilet': Toilet, 'furniture:sink': ShowerHead, 'furniture:shower': ShowerHead, 'furniture:bathtub': Bath,
  'furniture:car': Car, 'furniture:plant_pot': Sprout, 'furniture:floor_lamp': Lamp, text: Type, dimension: Ruler,
  column: Cylinder, beam: RectangleHorizontal, footing: SquareDashed,
  'furniture:chair': Armchair, 'furniture:stove': Flame, 'furniture:tv': Tv, 'furniture:bookshelf': Library,
  'furniture:coffee_table': Table2, 'furniture:nightstand': Box, 'furniture:dresser': Boxes, 'furniture:rug': Frame,
  'furniture:kitchen_island': ChefHat, 'furniture:washing_machine': WashingMachine,
}
TOOL_ICONS['furniture:sink'] = Droplet

export const TAB_ICONS = {
  layers: Layers, tools: Pencil, props: SlidersHorizontal, site: MapIcon, rules: Scale, structure: Building2, build: ClipboardList, interior: Sofa,
  cost: Calculator, review: ShieldCheck,
}

// Amenity categories: icon + accent colour (used in lists and map markers)
export const AMENITY = {
  hospital: [Hospital, '#ef4444'], pharmacy: [Pill, '#f43f5e'], school: [School, '#f59e0b'], fuel: [Fuel, '#0ea5e9'],
  mall: [ShoppingBag, '#a855f7'], transport: [TrainFront, '#6366f1'], bus_stop: [Bus, '#6366f1'], bank: [Landmark, '#14b8a6'],
  police: [Siren, '#2563eb'], park: [Trees, '#22c55e'], food: [Utensils, '#f97316'], worship: [Church, '#8b5cf6'],
  hardware: [Hammer, '#78716c'], furniture: [Sofa, '#d97706'],
}

export function AmenityIcon({ k, size = 16 }) {
  const [Icon, color] = AMENITY[k] || [MapIcon, '#64748b']
  return (
    <span className="am-chip" style={{ background: `${color}1a`, color }}>
      <Icon size={size} strokeWidth={2} />
    </span>
  )
}
