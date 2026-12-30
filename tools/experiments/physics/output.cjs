'use strict';
const path=require('node:path');
// Standalone commands keep their original baselines. The suite isolates
// its outputs so an earlier run can never satisfy a missing stage.
const run=process.env.BG_LAB_RUN||'';
if(run&&!/^suite-[a-zA-Z0-9_-]+$/.test(run))throw Error('Invalid lab run directory');
module.exports=(name='')=>path.resolve(__dirname,'../../../local',run,name);
