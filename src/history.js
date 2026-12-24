const LIMIT=20;
export const newHistory=board=>({past:[],present:board,future:[]});
export function historyReducer(state,action){
  const {past,present,future}=state;
  switch(action.type){
    case "edit":
      if(action.board===present)return state;
      return {past:[...past.slice(1-LIMIT),present],present:action.board,future:[]};
    case "undo":
      if(!past.length)return state;
      return {past:past.slice(0,-1),present:past.at(-1),future:[present,...future]};
    case "redo":
      if(!future.length)return state;
      return {past:[...past.slice(1-LIMIT),present],present:future[0],future:future.slice(1)};
    case "reset":return newHistory(action.board);
    default:return state;
  }
}
