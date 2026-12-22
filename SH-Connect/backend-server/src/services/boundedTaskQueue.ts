/** Bounded background work; overload is reported instead of retaining unlimited promises. */
export class BoundedTaskQueue{
  private running=0;private waiting:Array<()=>void>=[];
  constructor(readonly concurrency:number,readonly capacity:number){}
  run<T>(task:()=>Promise<T>,priority=false):Promise<T|null>{
    if(this.running+this.waiting.length>=this.capacity)return Promise.resolve(null);
    return new Promise((resolve,reject)=>{
      const begin=()=>{
        this.running++;
        void Promise.resolve().then(task).then(resolve,reject).finally(()=>{this.running--;this.waiting.shift()?.();});
      };
      if(this.running<this.concurrency)begin();else if(priority)this.waiting.unshift(begin);else this.waiting.push(begin);
    });
  }
  get size(){return this.running+this.waiting.length;}
}
