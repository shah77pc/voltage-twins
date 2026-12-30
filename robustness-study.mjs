import {mkdir,writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {runExperiment} from './experiment.mjs';
const output=process.argv[2]; if(!output)throw Error('Usage: node robustness-study.mjs <new-directory>');
await mkdir(output);
// Independently fixed follow-up seeds, declared before running this follow-up.
const seeds=[7,17,27,37,47]; const runs=[];
for(const seed of seeds){const result=runExperiment({seed,count:96,dtMs:0.05});await writeFile(join(output,`seed-${seed}.json`),JSON.stringify(result,null,2)+'\n',{flag:'wx'});runs.push({seed,status:result.status,matching:result.matching.map(s=>({id:s.id,pairCount:s.pairs.length,eligibleCount:s.eligibleCount,status:s.status})),summary:result.summary,control:result.control.status,robustness:result.robustness.reduce((o,x)=>(o[x.status]=(o[x.status]||0)+1,o),{})});}
const rows=runs.flatMap(r=>r.summary.map(s=>({seed:r.seed,...s}))); const keys=['seed','toleranceId','amplitudeUaCm2','dtMs','matchingStatus','attemptedRows','validRows','unresolvedRows','discordantCount','discordantFraction','meanVoltageRmseMv','maxVoltageRmseMv'];await writeFile(join(output,'summary.csv'),[keys.join(','),...rows.map(r=>keys.map(k=>r[k]??'').join(','))].join('\n')+'\n',{flag:'wx'});await writeFile(join(output,'study.json'),JSON.stringify({protocol:'Fixed five-seed follow-up, same exact probe grid and matching thresholds as initial seed 42. All seeds retained. This is not a clinical or biological validation.',seeds,runs},null,2)+'\n',{flag:'wx'});
console.log(JSON.stringify(runs.map(r=>({seed:r.seed,status:r.status,pairs:r.matching,control:r.control,robustness:r.robustness})),null,2));
