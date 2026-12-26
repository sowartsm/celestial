"use client";
import {useEffect,useId,useRef,useState,type KeyboardEvent,type PointerEvent} from "react";
import {Check,ChevronDown,Plus,X} from "lucide-react";
import {isGenderTag} from "@/lib/workspace/model";
import styles from "./workspace.module.css";

type Props={options:string[];selected:string[];onSelect:(tag:string)=>void;onCreate?:(tag:string)=>void;label:string;multiple?:boolean;disabled?:boolean;compact?:boolean;readOnly?:boolean;labels?:Record<string,string>;placeholder?:string;customValue?:boolean;recentKey?:string};

export default function TagPicker({options,selected,onSelect,onCreate,label,multiple=false,disabled=false,compact=false,readOnly=false,labels={},placeholder="Choose a tag",customValue=false,recentKey}:Props){
  const [open,setOpen]=useState(false);
  const [creating,setCreating]=useState(false);
  const [newTag,setNewTag]=useState("");
  const [hover,setHover]=useState<string|null>(null);
  const [recent,setRecent]=useState<string[]>([]);
  const root=useRef<HTMLDivElement>(null);
  const trigger=useRef<HTMLButtonElement>(null);
  const menu=useRef<HTMLDivElement>(null);
  const createInput=useRef<HTMLInputElement>(null);
  const pointer=useRef<number|null>(null);
  const lastPointerType=useRef("");
  const focusMenu=useRef(false);
  const id=useId();
  const available=[...new Set([...options,...selected])].filter(tag=>customValue||!onCreate||!isGenderTag(tag));
  const tags=[...new Set([...recent.filter(value=>available.includes(value)),...available])];
  // Local, bounded recency; reading on open shares ordering across profile and bulk pickers.
  const storageKey=recentKey?"celestial-picker-recent-v1:"+recentKey:null;
  function readRecent():string[]{
    if(!storageKey)return [];
    try{const stored:unknown=JSON.parse(localStorage.getItem(storageKey)||"[]");return Array.isArray(stored)?stored.filter((v):v is string=>typeof v==="string"&&v.length<=500).slice(0,12):[]}catch{return []}
  }
  function remember(value:string){
    if(!storageKey)return;
    try{localStorage.setItem(storageKey,JSON.stringify([value,...readRecent().filter(v=>v!==value)].slice(0,12)))}catch{/* Picker still works without storage. */}
  }
  function openMenu(){setRecent(readRecent());setOpen(true)}
  const display=(value:string)=>Object.prototype.hasOwnProperty.call(labels,value)?labels[value]:value;
  const trimmed=newTag.trim();
  const existing=tags.find(tag=>tag.toLowerCase()===trimmed.toLowerCase());
  const valid=!!trimmed&&!trimmed.includes("|")&&(customValue||!isGenderTag(trimmed))&&trimmed.length<=500;
  function close(){setOpen(false);setCreating(false);setNewTag("");setHover(null)}
  function pick(value:string){
    if(disabled||readOnly)return;
    onSelect(value);remember(value);
    if(!multiple){close();trigger.current?.focus();}
  }
  function create(){
    if(!valid||disabled||readOnly||!onCreate)return;
    if(existing){
      if(!selected.includes(existing))onSelect(existing);
      remember(existing);
    }else{onCreate(trimmed);remember(trimmed)}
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
    if(disabled||readOnly||event.pointerType!=="mouse"||event.button!==0)return;
    // Keep the trigger at the same coordinates while the menu opens.
    event.preventDefault();
    if(open){close();return;}
    openMenu();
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
    if(value!==null){pick(value);return;}
    const target=document.elementFromPoint(event.clientX,event.clientY);
    if(onCreate&&target?.closest("button[data-create]")&&menu.current?.contains(target)){setCreating(true);return;}
    if(!root.current?.contains(target))close();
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
    if(!open){focusMenu.current=true;openMenu();return;}
    const buttons=Array.from(menu.current?.querySelectorAll<HTMLButtonElement>("button[data-tag-option],button[data-create]")??[]);
    if(!buttons.length)return;
    const index=buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next=index<0?(event.key==="ArrowDown"?0:buttons.length-1):(index+(event.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length;
    buttons[next]?.focus();
  }
  const button=(!readOnly&&<button ref={trigger} type="button" className={styles.tagPickerTrigger} aria-label={label} aria-expanded={open} aria-controls={id} disabled={disabled}
      onPointerDown={start} onPointerMove={move} onPointerUp={finish} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onClick={event=>{if(event.detail===0||lastPointerType.current!=="mouse"){if(open)close();else openMenu()}}}>
      {compact?<Plus size={16}/>:<><span>{multiple?"Choose existing tags":selected.length?display(selected[0]):placeholder}</span><ChevronDown size={15}/></>}
    </button>);
  return <div ref={root} className={styles.tagPicker+(compact?" "+styles.compactTagPicker:(!onCreate||customValue)?" "+styles.choicePicker:"")} onKeyDown={keys}>
    {compact?<div className={styles.tagInlineRow}><span className={styles.tagInlineLabel}>Tags</span>{selected.map(tag=><span key={tag} className={styles.categoryChip}><span>{display(tag)}</span>{!readOnly&&<button type="button" disabled={disabled} aria-label={"Remove "+display(tag)} onClick={()=>onSelect(tag)}><X size={13}/></button>}</span>)}{!selected.length&&readOnly&&<span>—</span>}{button}</div>:button}
    {open&&!readOnly&&<div ref={menu} id={id} role="group" aria-label={label} className={styles.tagPickerMenu}>
      <div className={styles.tagPickerOptions}>
        {tags.map(tag=><button type="button" key={tag} data-tag-option={tag} aria-pressed={selected.includes(tag)} className={hover===tag?styles.tagPickerHovered:undefined} onClick={()=>pick(tag)}><span>{display(tag)}</span>{selected.includes(tag)&&<Check size={14}/>}</button>)}
        {!tags.length&&<p className={styles.muted}>{customValue||!onCreate?"No existing options.":"No existing tags."}</p>}
      </div>
      {onCreate&&(!creating?<button type="button" data-create className={styles.tagPickerCreate} onClick={()=>setCreating(true)}><Plus size={14}/> {customValue?"Add new value":"Create tag"}</button>:<div className={styles.tagPickerNew}>
        <input ref={createInput} aria-label={customValue?"New "+label.toLowerCase():"New tag name"} placeholder={customValue?"Type new value":"Type new tag"} maxLength={500} value={newTag} onChange={event=>setNewTag(event.target.value)} onKeyDown={event=>{if(event.key==="Enter"){event.preventDefault();create()}}}/>
        <button type="button" className={styles.secondary} disabled={!valid} onClick={create}>{existing?"Use":"Add"}</button>
      </div>)}{creating&&!customValue&&isGenderTag(trimmed)&&<p className={styles.muted}>Use Gender for M/F.</p>}
    </div>}
  </div>;
}
