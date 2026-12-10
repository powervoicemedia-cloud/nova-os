const fs=require('node:fs');
const path=require('node:path');
const {volumes}=require('./windows.cjs');
function snapshot(){
  const drives=volumes().flatMap(({letter,root})=>{
    try{
      const stat=fs.statfsSync(root);
      return [{letter,usedBytes:(stat.blocks-stat.bfree)*stat.bsize,totalBytes:stat.blocks*stat.bsize}];
    }catch{return [];}
  });
  return {ok:true,drives};
}
module.exports={snapshot};
