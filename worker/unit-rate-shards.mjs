import {encode,decode} from './snapshot.mjs';

// Historical annual tables are needed for one selected course at a time. Keep
// small independent shards out of startup decoding, retaining the newest rate
// as a scalar for catalog-wide filtering.
export function externalizeUnitRates(store,write){
  const shards=new Map(),paths=new Map();
  for(const course of store.courses){
    if(!course.unitRates?.length)continue;
    const family=course.baseKey||course.base||course.name||course.id;
    const bucket=[...family].reduce((sum,c)=>(sum*31+c.charCodeAt(0))>>>0,0)%64;
    if(!shards.has(bucket))shards.set(bucket,new Map());
    shards.get(bucket).set(course.id,course.unitRates);
    course.newestAvailableUnitRate=course.unitRates.find(u=>u&&u.registered>=10)||null;
    delete course.unitRates;
    paths.set(course.id,`/bundle/unit-rate-shards/${bucket}.json`);
  }
  for(const [bucket,data] of shards)write(`/bundle/unit-rate-shards/${bucket}.json`,encode(data));
  store.unitRateFiles=paths;
  return shards.size;
}

export function hydrateUnitRates(store,read){
  const cache=new Map();
  for(const [id,path] of store.unitRateFiles||[]){
    const course=store.byId.get(id);if(!course)throw Error('Unknown unit-rate course: '+id);
    Object.defineProperty(course,'unitRates',{enumerable:true,configurable:true,get(){
      if(!cache.has(path))cache.set(path,decode(read(path)));
      const rates=cache.get(path).get(id);
      if(!Array.isArray(rates))throw Error('Missing annual table: '+id);
      Object.defineProperty(course,'unitRates',{enumerable:true,configurable:true,writable:true,value:rates});
      return rates;
    }});
  }
  return store;
}
