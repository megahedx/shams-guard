const fs=require('fs');
fs.mkdirSync("/tmp/shams",{recursive:true,mode:0o700});
const credentials={};
for(const user of ['edge_nodered','zB_gw','zC_lns']){
 credentials[user]={user,password:process.env[user.toUpperCase()+'_PASSWORD']};
}
fs.copyFileSync('/app/flows.json','/tmp/shams/flows.json');
fs.writeFileSync('/tmp/shams/flows_cred.json',JSON.stringify(credentials),{mode:0o600});
