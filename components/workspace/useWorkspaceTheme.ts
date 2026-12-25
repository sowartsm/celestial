"use client";

import { useEffect, useState } from "react";

type Theme = "dark" | "light";
const key = "celestial-workspace-theme";

export function useWorkspaceTheme() {
  const [theme,setTheme]=useState<Theme>("dark");
  useEffect(()=>{
    try {
      const saved=localStorage.getItem(key);
      if(saved==="dark"||saved==="light")setTheme(saved);
    } catch { /* Storage can be disabled. */ }
  },[]);
  function toggleTheme(){
    const next=theme==="dark"?"light":"dark";
    setTheme(next);
    try {localStorage.setItem(key,next);} catch { /* Theme still works in memory. */ }
  }
  return [theme,toggleTheme] as const;
}
