// Undo/redo reducer around the drawing document.
const LIMIT = 100

export const initHistory = (present) => ({ past: [], present, future: [] })

export function historyReducer(state, action) {
  switch (action.type) {
    case 'commit': {
      if (action.drawing === state.present) return state
      return { past: [...state.past, state.present].slice(-LIMIT), present: action.drawing, future: [] }
    }
    case 'replace': // live update while dragging (no new undo step)
      return { ...state, present: action.drawing }
    case 'begin': // snapshot before a drag
      return { ...state, past: [...state.past, state.present].slice(-LIMIT), future: [] }
    case 'undo': {
      if (!state.past.length) return state
      const prev = state.past[state.past.length - 1]
      return { past: state.past.slice(0, -1), present: prev, future: [state.present, ...state.future] }
    }
    case 'redo': {
      if (!state.future.length) return state
      const [next, ...rest] = state.future
      return { past: [...state.past, state.present], present: next, future: rest }
    }
    case 'load':
      return initHistory(action.drawing)
    default:
      return state
  }
}
