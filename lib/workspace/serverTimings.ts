// Request-local timings only: never include user IDs, keys or token contents.
export class ServerTimings {
  private readonly started=performance.now();
  private readonly spans:string[]=[];
  async measure<T>(name:string,work:()=>PromiseLike<T>):Promise<T>{
    const start=performance.now();
    try{return await work()}
    finally{this.spans.push(name+";dur="+Math.max(0,performance.now()-start).toFixed(2))}
  }
  record(name:string,duration:unknown){
    if(typeof duration==="number"&&Number.isFinite(duration)&&duration>=0)this.spans.push(name+";dur="+duration.toFixed(2));
  }
  finish<T extends Response>(response:T):T{
    response.headers.set("Server-Timing",[...this.spans,"total;dur="+Math.max(0,performance.now()-this.started).toFixed(2)].join(", "));
    return response;
  }
}
