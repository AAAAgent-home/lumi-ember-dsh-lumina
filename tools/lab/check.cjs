const {app}=require('electron');
const paths={packaged:app.isPackaged,electron:process.versions.electron};
for(const key of ['userData','logs','home','appData','temp','exe']){
 try{paths[key]=app.getPath(key)}catch(e){paths[key]=e.message}
}
console.log('ISOLATION',JSON.stringify(paths));
app.exit(0);
