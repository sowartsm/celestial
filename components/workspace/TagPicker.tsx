"use client";
import {useEffect,useId,useRef,useState,type KeyboardEvent,type PointerEvent} from "react";
import {Check,ChevronDown,Plus} from "lucide-react";
import {isGenderTag} from "@/lib/workspace/model";
import styles from "./workspace.module.css";

type Props={options:string[];selected:string[];onSelect:(tag:string)=>void;onCreate:(tag:string)=>void;label:string;multiple?:boolean;disabled?:boolean;compact?:boolean};

export default function TagPicker({options,selected,onSelect,onCreate,label,multiple=false,disabled=false,compact=false}:Props){
  const [open,setOpen]=useState(false);
  const [creating,setCreating]=useState(false);
  const [newTag,setNewTag]=useState("");
  const [hover,setHover]=useState<string|null>(null);
  const root=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const menu=useRef<HTMLDivElement>(null);
  const createInput=useRef<HTMLInputElement>(null);
  const pointer=useRef<number|null>(null);
  const lastPointerType=useRef("");
  const focusMenu=useRef(false);
  const id=useId();
  const tags=[...new Set([...options,...selected])].filter(tag=>!isGenderTag(tag));
  const trimmed=newTag.trim();
  const existing=tags.find(tag=>tag.toLowerCase()===trimmed.toLowerCase());
  const valid=!!trimmed&&!trimmed.includes("|")&&!isGenderTag(trimmed)&&trimmed.length<=500;
  function close(){setOpen(false);setCreating(false);setNewTag("");setHover(null)}
  function pick(value:string){
    if(disabled)return;
    onSelect(value);
    if(!multiple){close();trigger.current?.focus();}
  }
  function create(){
    if(!valid||disabled)return;
    if(existing){
      if(!selected.includes(existing))onSelect(existing);
    }else onCreate(trimmed);
    setNewTag("");setCreating(false);
    if(!multiple)close();
    trigger.current?.focus();
  }
  function optionAt(x:number,y:number){
    const el=document.elementFromPoint(x,y)?.closest<HTMLButtonElement>("button[data-tag-option]");
    return el&&menu.current?.contains(el)?el.dataset.tagOption??null:null;
  }
  function start(event:PointerEvent<HTMLButtonElement>){
    lastPointerType.current=event.pointerType;
    if(disabled||event.pointerType!=="mouse"||event.button!==0)return;
    if(open){close();return;}
    setOpen(true);
    pointer.current=event.pointerId;
    event.currentTarget.setPointerCapture(event.pointerId);
  }
  function move(event:PointerEvent<HTMLButtonElement>){
    if(pointer.current===event.pointerId)setHover(optionAt(event.clientX,event.clientY));
  }
  function finish(event:PointerEvent<HTMLButtonElement>){
    if(pointer.current!==event.pointerId)return;
    pointer.current=null;setHover(null);
    const value=optionAt(event.clientX,event.clientY);
    if(value!==null)pick(value);
    else if(!root.current?.contains(document.elementFromPoint(event.clientX,event.clientY)))close();
  }
  function cancel(){pointer.current=null;setHover(null)}
  useEffect(()=>{
    if(!open)return;
    const outside=(event:globalThis.PointerEvent)=>{if(!root.current?.contains(event.target as Node))close()};
    document.addEventListener("pointerdown",outside);
    return()=>document.removeEventListener("pointerdown",outside);
  },[open]);
  useEffect(()=>{
    if(open&&focusMenu.current){focusMenu.current=false;menu.current?.querySelector<HTMLButtonElement>("button")?.focus()}
  },[open]);
  useEffect(()=>{if(creating)createInput.current?.focus()},[creating]);
  function keys(event:KeyboardEvent<HTMLDivElement>){
    if(event.key==="Escape"&&open){event.preventDefault();event.stopPropagation();close();trigger.current?.focus();return;}
    if(event.key!=="ArrowDown"&&event.key!=="ArrowUp")return;
    if(event.target instanceof HTMLInputElement)return;
    event.preventDefault();event.stopPropagation();
    if(!open){focusMenu.current=true;setOpen(true);return;}
    const buttons=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button[data-tag-option],button[data-create]")??[]);
    if(!buttons.length)return;
    const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next=index<0?(event.key==="ArrowDown"?0:buttons.length-1):(index+(event.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length;
    buttons[next]?.focus();
  }
  return <div ref={root} className={styles.tagPicker+(compact?" "+styles.compactTagPicker:"")} onKeyDown={keys}>
    <button ref={trigger} type="button" className={styles.tagPickerTrigger} aria-label={label} aria-expanded={open} aria-controls={id} disabled={disabled}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onClick={event=>{if(event.detail===0||lastPointerType.current!=="mouse"){if(open)close();else setOpen(true)}}}>
      {compact?<><Plus size={14}/><span>Add tag</span></>:<><span>{multiple?"Choose existing tags":selected[0]||"Choose a tag"}</span><ChevronDown size={15}/></>}
    </button>
    {open&&<div ref={menu} id={id} role="group" aria-label={label} className={styles.tagPickerMenu}>
      <div className={styles.tagPickerOptions}>
        {tags.map(tag=><button type="button" key={tag} data-tag-option={tag} aria-pressed={selected.includes(tag)} className={hover===tag?styles.tagPickerHovered:undefined} onClick={()=>pick(tag)}><span>{tag}</span>{selected.includes(tag)&&<Check size={14}/>}</button>)}
        {!tags.length&&<p className={styles.muted}>No existing tags.</p>}
      </div>
      {!creating?<button type="button" data-create className={styles.tagPickerCreate} onClick={()=>setCreating(true)}><Plus size={14}/> New tag</button>:<div className={styles.tagPickerNew}>
        <input ref={createInput} aria-label="New tag name" placeholder="Type new tag" maxLength={500} value={newTag} onChange={event=>setNewTag(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();create()}}}/>
        <button type="button" className={styles.secondary} disabled={!valid} onClick={create}>{existing?"Use":"Add"}</button>
      </div>}{creating&&isGenderTag(trimmed)&&<p className={styles.muted}>Use Gender for M/F.</p>}
    </div>}
  </div>;
}
