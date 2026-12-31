import {parentPort,workerData} from 'node:worker_threads';
import {parseFile,TrackType} from 'music-metadata';

if(!parentPort||typeof workerData?.file!=='string')throw Error('Status media probe requires an internal worker.');
try{
 const metadata=await parseFile(workerData.file,{duration:true,skipCovers:true,maxMemoryAllocation:1_048_576,maxMetadataEntries:1000,maxWarnings:10});
 const video=metadata.tracks.filter(track=>track.type===TrackType.video);
 const durations=[metadata.format.containerDuration,metadata.format.duration,...metadata.tracks.map(track=>track.duration)].filter(value=>value!==undefined);
 parentPort.postMessage({hasVideo:metadata.format.hasVideo===true&&video.length>0&&video.every(track=>typeof track.duration==='number'&&Number.isFinite(track.duration)&&track.duration>0),durations});
}catch{parentPort.postMessage({hasVideo:false,durations:[]});}
