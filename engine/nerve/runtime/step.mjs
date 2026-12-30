// One fixed simulation step for the lab and the offline workspace.
export function stepPrograms(world,runs,link){
 for(const p of runs.values())p.before();
 link?.prepare();
 try{world.step()}finally{
  for(const p of runs.values()){p.recital?.clear();p.gait?.clear();p.operation?.clear()}
 }
 for(const p of runs.values())p.after();
 link?.after()
}
