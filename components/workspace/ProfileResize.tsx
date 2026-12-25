"use client";

import { useEffect, useRef, useState, type RefObject, type PointerEvent, type KeyboardEvent } from "react";
import { clampProfileWidth, profileWidthBounds } from "./interactions";
import styles from "./workspace.module.css";

const storageKey="celestial-profile-width";
type Drag={id:number;startX:number;startWidth:number};

export default function ProfileResize({workspaceRef}:{workspaceRef:RefObject<HTMLDivElement|null>}) {
  const drag=useRef<Drag|null>(null);
  const [actual,setActual]=useState(440);
  const [max,setMax]=useState(620);
  const [resizing,setResizing]=useState(false);

  function getWidth(){
    const panel=workspaceRef.current?.lastElementChild;
    return panel instanceof HTMLElement?Math.round(panel.getBoundingClientRect().width):440;
  }
  function remember(width:number){
    try{localStorage.setItem(storageKey,String(width))}catch{/* Optional preference. */}
  }
  function applyWidth(width:number){
    const workspace=workspaceRef.current;
    if(!workspace)return width;
    const adjusted=clampProfileWidth(width,workspace.clientWidth);
    workspace.style.setProperty("--profile-width",adjusted+"px");
    return adjusted;
  }
  useEffect(()=>{
    const workspace=workspaceRef.current;
    if(!workspace)return;
    try{
      const stored=localStorage.getItem(storageKey);
      if(stored!==null&&Number.isFinite(Number(stored))&&Number(stored)>0)
        workspace.style.setProperty("--profile-width",Number(stored)+"px");
    }catch{/* Keep responsive default. */}
    const measure=()=>{
      if(drag.current||window.innerWidth<=780)return;
      const bounds=profileWidthBounds(workspace.clientWidth);
      setMax(bounds.max);setActual(Math.max(bounds.min,Math.min(bounds.max,getWidth())));
    };
    measure();
    const observer=new ResizeObserver(measure);
    observer.observe(workspace);
    return()=>observer.disconnect();
  },[workspaceRef]);

  function start(event:PointerEvent<HTMLDivElement>){
    if(event.button!==0||drag.current)return;
    drag.current={id:event.pointerId,startX:event.clientX,startWidth:getWidth()};
    event.currentTarget.setPointerCapture(event.pointerId);
    workspaceRef.current?.setAttribute("data-resizing","true");
    setResizing(true);
    event.preventDefault();
  }
  function move(event:PointerEvent<HTMLDivElement>){
    const active=drag.current;
    if(!active||active.id!==event.pointerId)return;
    // Only change a CSS variable during the drag, not the React workspace state.
    applyWidth(active.startWidth+active.startX-event.clientX);
  }
  function finish(event:PointerEvent<HTMLDivElement>){
    if(drag.current?.id!==event.pointerId)return;
    drag.current=null;
    workspaceRef.current?.removeAttribute("data-resizing");
    const width=getWidth();
    setActual(width);setResizing(false);remember(width);
    if(event.currentTarget.hasPointerCapture(event.pointerId))event.currentTarget.releasePointerCapture(event.pointerId);
  }
  function reset(){
    workspaceRef.current?.style.removeProperty("--profile-width");
    try{localStorage.removeItem(storageKey)}catch{/* Optional preference. */}
    setActual(getWidth());
  }
  function keyboard(event:KeyboardEvent<HTMLDivElement>){
    const workspace=workspaceRef.current;
    if(!workspace)return;
    const {min,max}=profileWidthBounds(workspace.clientWidth);
    let width=getWidth();
    if(event.key==="ArrowLeft")width+=event.shiftKey?40:16;
    else if(event.key==="ArrowRight")width-=event.shiftKey?40:16;
    else if(event.key==="Home")width=min;
    else if(event.key==="End")width=max;
    else return;
    event.preventDefault();
    event.stopPropagation();
    const adjusted=applyWidth(width);
    setActual(adjusted);remember(adjusted);
  }
  return <div className={styles.resizeHandle} role="separator" tabIndex={0} aria-label="Resize player profile"
    aria-orientation="vertical" aria-valuemin={300} aria-valuemax={max} aria-valuenow={actual}
    title="Drag to resize · Double-click to reset" data-active={resizing}
    onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={finish} onLostPointerCapture={finish}
    onDoubleClick={reset} onKeyDown={keyboard}/>;
}
