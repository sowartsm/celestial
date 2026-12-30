// Serial background writes with a confirmed snapshot and a replayable local queue.
// A failed request is never automatically retried: it may have committed before
// a timeout/refresh error. Later, never-sent actions can be resumed explicitly.
export type PendingSave<A>={id:number;action:A;description:string};
type SaveProblem<A>={failed:PendingSave<A>;message:string;refreshing:boolean;refreshed:boolean;refreshError?:string};
export type SaveSnapshot<S,A>={confirmed:S;visible:S;pending:PendingSave<A>[];problem:SaveProblem<A>|null};
export type SaveTransport<S,A,D>={mutate:(action:A)=>Promise<D>;merge:(confirmed:S,delta:D)=>S;reload:()=>Promise<S>};

const errorMessage=(e:unknown)=>e instanceof Error?e.message:"Unable to save changes.";

export class BackgroundSaveQueue<S,A,D=S>{
  private snapshot:SaveSnapshot<S,A>;
  private readonly listeners=new Set<()=>void>();
  private running=false;
  private nextId=0;
  private readonly reduce:(state:S,action:A)=>S;
  private readonly transport?:SaveTransport<S,A,D>;

  constructor(initial:S,reduce:(state:S,action:A)=>S,transport?:SaveTransport<S,A,D>){
    this.reduce=reduce;this.transport=transport;
    this.snapshot={confirmed:initial,visible:initial,pending:[],problem:null};
  }

  getSnapshot=()=>this.snapshot;
  subscribe=(listener:()=>void)=>{
    this.listeners.add(listener);
    return()=>{this.listeners.delete(listener)};
  };

  private publish(confirmed:S,pending:PendingSave<A>[],problem:SaveProblem<A>|null){
    // During recovery display what is confirmed, not work that might have failed.
    const visible=problem?confirmed:pending.reduce((state,item)=>this.reduce(state,item.action),confirmed);
    this.snapshot={confirmed,visible,pending,problem};
    this.listeners.forEach(fn=>fn());
  }

  enqueue(action:A,description:string):boolean{
    const {visible,confirmed,pending,problem}=this.snapshot;
    if(problem)return false;
    const next=this.reduce(visible,action);
    if(next===visible)return false;
    if(!this.transport){this.publish(next,[],null);return true;}
    const item={id:++this.nextId,action,description};
    this.publish(confirmed,[...pending,item],null);
    void this.pump();
    return true;
  }

  private async pump(){
    if(this.running||!this.transport)return;
    this.running=true;
    try{
      while(this.snapshot.pending.length&&!this.snapshot.problem){
        const item=this.snapshot.pending[0];
        try{
          const delta=await this.transport.mutate(item.action);
          const confirmed=this.transport.merge(this.snapshot.confirmed,delta);
          // Preserve any edits queued while this write was in flight.
          this.publish(confirmed,this.snapshot.pending.filter(x=>x.id!==item.id),null);
        }catch(e){
          this.publish(this.snapshot.confirmed,this.snapshot.pending.filter(x=>x.id!==item.id),{
            failed:item,message:errorMessage(e),refreshing:false,refreshed:false,
          });
          await this.refresh();
          break;
        }
      }
    }finally{
      this.running=false;
      // Covers a resume or enqueue occurring as the previous pump finishes.
      if(this.snapshot.pending.length&&!this.snapshot.problem)void this.pump();
    }
  }

  // Merge a deferred read only if the target has not changed while it was in
  // flight and no conflicting write is awaiting confirmation. Independent
  // pending actions are replayed over the resulting confirmed state.
  hydrate=async(read:()=>Promise<D>,relevant:(action:A)=>boolean,unchanged:(before:S,after:S)=>boolean):Promise<boolean>=>{
    const start=this.snapshot;
    if(!this.transport||start.pending.some(item=>relevant(item.action))||start.problem?.refreshing)return false;
    const delta=await read();
    const current=this.snapshot;
    if(current.pending.some(item=>relevant(item.action))||current.problem?.refreshing||!unchanged(start.confirmed,current.confirmed))return false;
    const confirmed=this.transport.merge(current.confirmed,delta);
    this.publish(confirmed,current.pending,current.problem);
    return true;
  };

  // Evict only confirmed read caches. Never touch pending writes or recovery.
  compact=(trim:(state:S)=>S):boolean=>{
    if(this.running||this.snapshot.pending.length||this.snapshot.problem)return false;
    const current=this.snapshot.confirmed;
    const next=trim(current);
    if(next===current)return false;
    this.publish(next,[],null);
    return true;
  };

  // Optional explicit refresh. Never overwrite a newer confirmed snapshot or
  // interrupt work the user queued while the GET request was in flight.
  sync=async():Promise<boolean>=>{
    const start=this.snapshot;
    if(!this.transport||this.running||start.pending.length||start.problem)return false;
    const confirmed=await this.transport.reload();
    if(this.snapshot!==start)return false;
    this.publish(confirmed,[],null);
    return true;
  };

  refresh=async()=>{
    const problem=this.snapshot.problem;
    if(!problem||problem.refreshing||!this.transport)return;
    const id=problem.failed.id;
    this.publish(this.snapshot.confirmed,this.snapshot.pending,{...problem,refreshing:true,refreshError:undefined});
    try{
      const confirmed=await this.transport.reload();
      if(this.snapshot.problem?.failed.id!==id)return;
      this.publish(confirmed,this.snapshot.pending,{...problem,refreshing:false,refreshed:true,refreshError:undefined});
    }catch(e){
      if(this.snapshot.problem?.failed.id!==id)return;
      this.publish(this.snapshot.confirmed,this.snapshot.pending,{...problem,refreshing:false,refreshed:false,refreshError:errorMessage(e)});
    }
  };

  resume=()=>{
    const {problem,confirmed,pending}=this.snapshot;
    if(!problem?.refreshed||problem.refreshing)return;
    this.publish(confirmed,pending,null);
    void this.pump();
  };

  discard=()=>{
    const {problem,confirmed}=this.snapshot;
    if(!problem?.refreshed||problem.refreshing)return;
    this.publish(confirmed,[],null);
  };

  // Only used when the user explicitly leaves the workspace after an error.
  abandon=()=>{
    if(this.snapshot.problem)this.publish(this.snapshot.confirmed,[],null);
  };
}
