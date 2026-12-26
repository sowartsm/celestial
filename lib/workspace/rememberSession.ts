// Supabase owns the token serialization. Use a project-specific storage key so
// staging and any later deployment do not accidentally share auth state.
export const rememberedSessionKey="celestial-v2-auth:"+String(process.env.NEXT_PUBLIC_CELESTIAL_STAGING_URL??"");
export function canRememberSession():boolean{
  if(typeof window==="undefined"||!window.isSecureContext)return false;
  try{
    const probe=rememberedSessionKey+":probe";
    window.localStorage.setItem(probe,"1");
    window.localStorage.removeItem(probe);
    return true;
  }catch{return false;}
}
export function hasRememberedSession():boolean{
  if(typeof window==="undefined"||!window.isSecureContext)return false;
  try{return window.localStorage.getItem(rememberedSessionKey)!==null;}catch{return false;}
}
export function clearRememberedSession():void{
  try{
    window.localStorage.removeItem(rememberedSessionKey);
    window.localStorage.removeItem(rememberedSessionKey+"-code-verifier");
    window.localStorage.removeItem(rememberedSessionKey+"-user");
  }catch{/* Storage may be unavailable. */}
}
export function launchedAsApp():boolean{
  if(typeof window==="undefined")return false;
  return window.matchMedia("(display-mode: standalone)").matches||
    (navigator as Navigator&{standalone?:boolean}).standalone===true;
}
