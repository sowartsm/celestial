// Small browser interactions shared by the demo and staging workspace.
export function nextPlayerIndex(total:number,selected:number,direction:1|-1,page:number,pageSize:number):number {
  if(total<=0)return -1;
  if(selected<0)return Math.max(0,Math.min(total-1,direction===1?page*pageSize:(page+1)*pageSize-1));
  return Math.max(0,Math.min(total-1,selected+direction));
}
export function profileWidthBounds(workspaceWidth:number) {
  const min=300;
  const max=Math.max(min,Math.min(620,workspaceWidth-340));
  return {min,max};
}
export function clampProfileWidth(width:number,workspaceWidth:number) {
  const {min,max}=profileWidthBounds(workspaceWidth);
  return Math.max(min,Math.min(max,Math.round(width)));
}
export async function copyText(value:string) {
  // The direct Clipboard API is unavailable on some HTTP LAN previews.
  if(navigator.clipboard?.writeText){
    try{await navigator.clipboard.writeText(value);return;}catch{/* Try selection fallback. */}
  }
  const before=document.activeElement;
  const textarea=document.createElement("textarea");
  textarea.value=value;
  textarea.readOnly=true;
  textarea.style.cssText="position:fixed;left:0;top:0;width:1px;height:1px;opacity:0;pointer-events:none";
  document.body.appendChild(textarea);
  try{
    textarea.focus({preventScroll:true});
    textarea.select();
    textarea.setSelectionRange(0,value.length);
    if(!document.execCommand("copy"))throw new Error("Clipboard unavailable");
  }finally{
    textarea.remove();
    if(before instanceof HTMLElement)before.focus({preventScroll:true});
  }
}
