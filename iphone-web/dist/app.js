"use strict";

const $ = (id) => document.getElementById(id);
const MAX_GAP_MS = 15000;
const DB_NAME = "soartrace-iphone-web-v1";
const GOOGLE_KEY_NAME = "soartrace-web-google-demo-key";
const VIEW_NAMES = {terrain:"3D TERRAIN",streets:"STREET MAP",nasa:"NASA IMAGERY",satellite:"GOOGLE SATELLITE",google3d:"GOOGLE 3D",track3d:"3D TRACK"};
const demo = makeDemo();
let flight = demo;
let view = "terrain";
let map = null;
let mapMarker = null;
let googleMap = null;
let googleMarker = null;
let mapGeneration = 0;
let playTimer = null;
let replayMs = 0;
let replaySpeed = 8;
let watchId = null;
let toastTimer = null;
let mapOrbit = {yaw:-.7,tilt:.72,zoom:1};
let library = [];
let database = null;
let loadedAccountId = null;
let syncingCloud = false;

function makeDemo(){
  const start=Date.UTC(2026,4,3,1,0), fixes=[];
  for(let s=0;s<=1080;s+=3){
    const u=s/1080,theta=u*5*Math.PI,climb=Math.min(1,s/190),descent=Math.min(1,(1080-s)/220);
    fixes.push({t:start+s*1000,lat:36.25+.015*Math.sin(theta)*Math.sin(u*Math.PI),lon:139.68+.025*Math.sin(u*Math.PI)+.009*Math.sin(theta*1.3)*Math.sin(u*Math.PI),alt:25+Math.max(0,Math.min(climb,descent))*(600+120*Math.sin(u*3*Math.PI)),accuracy:5,altitudeAccuracy:8,groundSpeed:22+4*Math.sin(theta),segmentStart:s===0});
  }
  return {id:"demo",name:"Tochigi · sample flight",createdAt:start,state:"ready",demo:true,saved:false,fixes};
}

function openDatabase(){
  if(database)return database;
  database=new Promise((resolve,reject)=>{
    const request=indexedDB.open(DB_NAME,1);
    request.onupgradeneeded=()=>request.result.createObjectStore("flights",{keyPath:"id"});
    request.onsuccess=()=>resolve(request.result);
    request.onerror=()=>reject(request.error);
  });
  return database;
}
async function dbAction(mode,action){
  const db=await openDatabase();
  return new Promise((resolve,reject)=>{
    const tx=db.transaction("flights",mode), store=tx.objectStore("flights"),request=action(store);
    tx.oncomplete=()=>resolve(request?.result);
    tx.onerror=()=>reject(tx.error);
    tx.onabort=()=>reject(tx.error);
  });
}
async function putFlight(item){await dbAction("readwrite",store=>store.put(item));}
async function removeFlight(id){await dbAction("readwrite",store=>store.delete(id));}
async function loadLibrary(){
  const all=await dbAction("readonly",store=>store.getAll());
  const owner=account.state.user?.id;
  const visible=item=>!item.ownerId||item.ownerId===owner;
  library=all.filter(item=>item.saved&&visible(item)).sort((a,b)=>b.createdAt-a.createdAt);
  const draft=all.find(item=>!item.saved&&visible(item));
  if(draft&&(flight.demo||flight.id===draft.id)){flight=draft; if(draft.state==="recording"){flight.state="paused";await putFlight(flight);}}
  renderLibrary();renderFlight();
}
function notify(message){
  const toast=$("toast");toast.textContent=message;toast.classList.add("show");
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>toast.classList.remove("show"),4400);
}
function timeLabel(seconds){const m=Math.floor(seconds/60),s=Math.floor(seconds%60);return `${String(m).padStart(2,"0")}:${String(s).padStart(2,"0")}`;}
function validFix(f){return Number.isFinite(f?.lat)&&Math.abs(f.lat)<=90&&Number.isFinite(f?.lon)&&Math.abs(f.lon)<=180&&Number.isFinite(f?.t);}
function distance(a,b){
  const rad=Math.PI/180,dlat=(b.lat-a.lat)*rad,dlon=(b.lon-a.lon)*rad;
  const h=Math.sin(dlat/2)**2+Math.cos(a.lat*rad)*Math.cos(b.lat*rad)*Math.sin(dlon/2)**2;
  return 6371008.8*2*Math.atan2(Math.sqrt(h),Math.sqrt(Math.max(0,1-h)));
}
function stats(fixes){
  let meters=0,segments=0,knownAlt=0;
  for(let i=0;i<fixes.length;i++){
    const f=fixes[i],prev=fixes[i-1];
    if(!prev||f.segmentStart||f.t-prev.t>MAX_GAP_MS)segments++;
    else meters+=distance(prev,f);
    if(f.alt!==null)knownAlt++;
  }
  return {meters,seconds:fixes.length>1?(fixes.at(-1).t-fixes[0].t)/1000:0,segments,knownAlt};
}
function sampleAt(fixes,t){
  if(!fixes.length)return {fix:null,gap:false};
  if(t<=fixes[0].t)return {fix:fixes[0],gap:false};
  if(t>=fixes.at(-1).t)return {fix:fixes.at(-1),gap:false};
  let lo=0,hi=fixes.length-1;
  while(lo+1<hi){const m=(lo+hi)>>1;if(fixes[m].t<=t)lo=m;else hi=m;}
  const a=fixes[lo],b=fixes[hi];
  if(b.segmentStart||b.t-a.t>MAX_GAP_MS)return {fix:null,gap:true};
  const r=(t-a.t)/(b.t-a.t),mix=(x,y)=>x+(y-x)*r,delta=((b.lon-a.lon+540)%360)-180;
  return {gap:false,fix:{...a,t,lat:mix(a.lat,b.lat),lon:((a.lon+delta*r+540)%360)-180,alt:a.alt===null||b.alt===null?null:mix(a.alt,b.alt)}};
}
function routeData(fixes){
  const stride=Math.max(1,Math.ceil(fixes.length/1200)),lines=[];let line=[];
  let west=Infinity,east=-Infinity,south=Infinity,north=-Infinity;
  for(let i=0;i<fixes.length;i++){
    const f=fixes[i];if(!validFix(f))continue;
    if(f.segmentStart||(i>0&&f.t-fixes[i-1].t>MAX_GAP_MS)){if(line.length>1)lines.push(line);line=[];}
    west=Math.min(west,f.lon);east=Math.max(east,f.lon);south=Math.min(south,f.lat);north=Math.max(north,f.lat);
    if(i%stride===0||i===fixes.length-1)line.push([f.lon,f.lat]);
  }
  if(line.length>1)lines.push(line);
  return {lines,center:validFix(fixes[0])?[fixes[0].lon,fixes[0].lat]:[139.68,36.25],bounds:Number.isFinite(west)?[[west,south],[east,north]]:null};
}
function selectTab(tab){
  for(const screen of document.querySelectorAll(".screen"))screen.classList.toggle("active",screen.id===`${tab}-screen`);
  for(const button of document.querySelectorAll(".tabbar button"))button.classList.toggle("active",button.dataset.tab===tab);
  window.scrollTo({top:0,behavior:"instant"});
  if(tab==="flight"&&map)requestAnimationFrame(()=>map.resize());
}
function selectFlight(item){if(flight.state==="recording"){notify("Stop recording before opening another flight.");return;}stopReplay();flight=item;replayMs=0;renderFlight();selectTab("flight");}
function renderFlight(){
  const isDemo=flight.demo,fixes=flight.fixes,total=stats(fixes);
  $("flight-eyebrow").textContent=isDemo?"EXPLORE A SAMPLE":flight.state==="recording"?"RECORDING NOW":"YOUR FLIGHT";
  $("flight-heading").textContent=isDemo?"See your flight unfold.":flight.state==="recording"?"Capture the moment.":"Relive the route.";
  $("flight-name").textContent=flight.name;
  $("flight-badge").textContent=isDemo?"SIMULATED":flight.state==="recording"?"LIVE":flight.saved?"SAVED":"DRAFT";
  $("detail-heading").textContent=isDemo?"A free first flight":flight.source==="gpx"?"Imported GPX flight":"Recording details";
  $("detail-body").textContent=isDemo?"This 18-minute synthetic flight lets you try replay without an account or GPS permission. Open the Home Screen app once online and let it load before using the sample offline.":`${fixes.length.toLocaleString()} fixes · ${total.segments} segments · ${total.knownAlt} altitude readings.`;
  $("replay-position").max=String(Math.max(1,total.seconds));
  $("replay-total").textContent=timeLabel(total.seconds);
  $("replay-card").classList.toggle("hidden",flight.state==="recording");
  $("record-live-actions").classList.toggle("hidden",flight.state!=="recording"&&flight.state!=="paused");
  $("record-idle-actions").classList.toggle("hidden",flight.state==="recording");
  $("record-ready-actions").classList.toggle("hidden",isDemo||flight.state!=="ready"||flight.saved||fixes.length<2);
  $("record-pause").textContent=flight.state==="paused"?"Resume":"Pause";
  $("record-start").textContent=flight.state==="paused"?"● New flight":"● Record a flight";
  $("record-status").textContent=flight.state==="recording"?"Recording in the foreground. Keep this web app open and the screen awake.":flight.state==="paused"?"Paused. Resume while the web app is open, or stop and review.":!isDemo&&!flight.ownerId?"Guest flight: it disappears after one complete replay. Sign in to keep it.":"";
  updateReplay();renderMap();
}
function updateReplay(){
  const total=stats(flight.fixes),duration=total.seconds*1000;
  replayMs=Math.min(replayMs,duration);
  const position=flight.fixes.length?sampleAt(flight.fixes,flight.fixes[0].t+replayMs):{fix:null,gap:false};
  $("replay-position").value=String(Math.floor(replayMs/1000));
  $("replay-current").textContent=timeLabel(replayMs/1000);
  $("stat-time").textContent=timeLabel(replayMs/1000);
  $("stat-alt").textContent=position.fix?.alt==null?"—":`${Math.round(position.fix.alt)} m`;
  $("stat-dist").textContent=`${(total.meters/1000).toFixed(1)} km`;
  $("stat-alt-label").textContent=flight.source==="gpx"?"GPX ALTITUDE":"DEVICE ALTITUDE";
  $("replay-toggle").disabled=flight.fixes.length<2;
  updateMapCursor(position.fix,position.gap);
}
function stopReplay(){if(playTimer){cancelAnimationFrame(playTimer);playTimer=null;}$("replay-toggle").textContent="▶ Replay flight";}
function toggleReplay(){
  if(playTimer){stopReplay();return;}
  const duration=stats(flight.fixes).seconds*1000;
  if(replayMs>=duration)replayMs=0;
  let last=performance.now();$("replay-toggle").textContent="Pause replay";
  const tick=(now)=>{const delta=now-last;last=now;replayMs=Math.min(duration,replayMs+delta*replaySpeed);updateReplay();if(replayMs>=duration){stopReplay();void finishGuestReplay();}else playTimer=requestAnimationFrame(tick);};
  playTimer=requestAnimationFrame(tick);
}
async function finishGuestReplay(){
  if(flight.demo||flight.ownerId)return;
  const finished=flight;
  await removeFlight(finished.id);
  flight=demo;replayMs=0;await loadLibrary();selectTab("account");
  notify("Guest replay finished. Its flight data was removed. Register to keep future flights.");
}

function clearMap(){
  mapGeneration++;
  if(map){map.remove();map=null;}
  mapMarker=null;googleMarker=null;googleMap=null;
  $("map").replaceChildren();
  $("map").style.display="block";
  $("track3d").classList.remove("active");
  $("map-overlay").classList.remove("show");
}
function showMapMessage(message){$("map-overlay").textContent=message;$("map-overlay").classList.add("show");}
function renderMap(){
  clearMap();const generation=mapGeneration,route=routeData(flight.fixes);
  $("map-badge").textContent=VIEW_NAMES[view];
  $("map-credit").textContent=view==="terrain"?"© Mapterhorn | OpenFreeMap © OpenMapTiles · OpenStreetMap":view==="streets"?"© OpenFreeMap © OpenMapTiles · OpenStreetMap":view==="nasa"?"NASA GIBS · NASA Earth Observatory (Blue Marble, 2004)":view==="track3d"?"":"© Google";
  $("map-note").textContent=view==="track3d"?"Drag to orbit the route. This grid is a reference plane, not terrain.":view==="nasa"?"Keyless NASA imagery shows a broad 2004 satellite mosaic. It has limited detail and needs internet.":"Map line shows the ground route; device altitude is shown below. Map tiles need internet.";
  if(view==="track3d"){$("map").style.display="none";$("track3d").classList.add("active");renderTrack3d();return;}
  if(view==="satellite"||view==="google3d"){void renderGoogle(route,generation);return;}
  if(!window.maplibregl){showMapMessage("Map renderer is unavailable. Check your connection or choose 3D track.");return;}
  const terrain=view==="terrain",nasa=view==="nasa";
  const nasaStyle={version:8,sources:{nasa:{type:"raster",tiles:["https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_NextGeneration/default/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpg"],tileSize:256,maxzoom:8}},layers:[{id:"nasa",type:"raster",source:"nasa"}]};
  showMapMessage("Loading map tiles…");
  try{
    map=new maplibregl.Map({container:"map",style:nasa?nasaStyle:`https://tiles.openfreemap.org/styles/${terrain?"liberty":"bright"}`,center:route.center,zoom:nasa?8:12,pitch:terrain?60:0,bearing:terrain?-28:0,attributionControl:false,antialias:true});
    map.on("load",()=>{
      if(generation!==mapGeneration||!map)return;
      try{
        if(terrain){map.addSource("terrain",{type:"raster-dem",url:"https://tiles.mapterhorn.com/tilejson.json",encoding:"terrarium"});map.setTerrain({source:"terrain",exaggeration:1});}
        map.addSource("route",{type:"geojson",data:{type:"Feature",geometry:{type:"MultiLineString",coordinates:route.lines},properties:{}}});
        map.addLayer({id:"route-halo",type:"line",source:"route",paint:{"line-color":"#07383b","line-width":8,"line-opacity":.8}});
        map.addLayer({id:"route-line",type:"line",source:"route",paint:{"line-color":"#49e6be","line-width":4}});
        map.addSource("cursor",{type:"geojson",data:{type:"FeatureCollection",features:[]}});
        map.addLayer({id:"cursor-dot",type:"circle",source:"cursor",paint:{"circle-radius":7,"circle-color":"#e8fff7","circle-stroke-color":"#083b3d","circle-stroke-width":3}});
        if(route.bounds&&Math.abs(route.bounds[1][0]-route.bounds[0][0])+Math.abs(route.bounds[1][1]-route.bounds[0][1])>.0001)map.fitBounds(route.bounds,{padding:40,duration:0,maxZoom:nasa?10:15,pitch:terrain?60:0,bearing:terrain?-28:0});
        $("map-overlay").classList.remove("show");updateReplay();
      }catch(error){showMapMessage(`Map layers could not load: ${error.message}`);}
    });
    setTimeout(()=>{if(generation===mapGeneration&&$("map-overlay").classList.contains("show"))showMapMessage("Map tiles did not load. Check your connection or choose 3D track.");},25000);
  }catch(error){showMapMessage(`Map could not start: ${error.message}`);}
}
async function renderGoogle(route,generation){
  const key=localStorage.getItem(GOOGLE_KEY_NAME);
  if(!key){showMapMessage("Add your Google Maps demo key in About to use this view.");return;}
  showMapMessage("Loading Google map…");
  try{
    if(!window.google?.maps?.importLibrary){
      await new Promise((resolve,reject)=>{const script=document.createElement("script");script.src=`https://maps.googleapis.com/maps/api/js?key=${encodeURIComponent(key)}&v=weekly&libraries=maps3d`;script.async=true;script.onload=resolve;script.onerror=()=>reject(new Error("Google Maps script did not load"));document.head.append(script);});
    }
    if(generation!==mapGeneration)return;
    const {Map3DElement,Polyline3DElement,Marker3DElement}=await google.maps.importLibrary("maps3d");
    if(generation!==mapGeneration)return;
    const span=route.bounds?Math.max((route.bounds[1][1]-route.bounds[0][1])*111000,(route.bounds[1][0]-route.bounds[0][0])*90000):3000;
    googleMap=new Map3DElement({center:{lat:route.center[1],lng:route.center[0],altitude:0},range:Math.max(1800,Math.min(100000,span*2.3)),tilt:view==="google3d"?72:0,heading:view==="google3d"?-28:0,mode:view==="google3d"?"HYBRID":"SATELLITE"});
    $("map").append(googleMap);
    for(const line of route.lines){const path=line.map(([lon,lat])=>{const fix=flight.fixes.find(f=>Math.abs(f.lon-lon)<.000001&&Math.abs(f.lat-lat)<.000001);return {lat,lng:lon,altitude:fix?.alt??0};});googleMap.append(new Polyline3DElement({path,altitudeMode:"ABSOLUTE",strokeColor:"#32efc3",outerColor:"#073c3c",strokeWidth:5,outerWidth:.5}));}
    googleMarker=new Marker3DElement({position:{lat:route.center[1],lng:route.center[0],altitude:0}});googleMap.append(googleMarker);
    $("map-overlay").classList.remove("show");updateReplay();
  }catch(error){if(generation===mapGeneration)showMapMessage("Google map could not load. Check the demo key and internet connection.");}
}
function updateMapCursor(fix,gap){
  if(view==="track3d"){renderTrack3d(fix,gap);return;}
  if(map?.getSource("cursor"))map.getSource("cursor").setData({type:"FeatureCollection",features:fix&&!gap?[{type:"Feature",geometry:{type:"Point",coordinates:[fix.lon,fix.lat]},properties:{}}]:[]});
  if(googleMarker&&fix&&!gap)googleMarker.position={lat:fix.lat,lng:fix.lon,altitude:fix.alt??0};
}

function renderTrack3d(cursor=null,gap=false){
  const fixes=flight.fixes,origin=fixes[0]??{lat:36.25,lon:139.68,alt:0};
  const point=(f)=>({x:6371008.8*((f.lon-origin.lon+540)%360-180)*Math.PI/180*Math.cos(origin.lat*Math.PI/180),y:6371008.8*(f.lat-origin.lat)*Math.PI/180,z:f.alt,fix:f});
  const all=fixes.map(point);
  let minX=0,maxX=0,minY=0,maxY=0,minZ=Infinity,maxZ=-Infinity;
  for(const p of all){minX=Math.min(minX,p.x);maxX=Math.max(maxX,p.x);minY=Math.min(minY,p.y);maxY=Math.max(maxY,p.y);if(p.z!==null){minZ=Math.min(minZ,p.z);maxZ=Math.max(maxZ,p.z);}}
  if(!Number.isFinite(minZ)){minZ=0;maxZ=0;}
  const extent=Math.max(150,maxX-minX,maxY-minY,maxZ-minZ),cx=(minX+maxX)/2,cy=(minY+maxY)/2;
  const project=(x,y,z)=>{
    x-=cx;y-=cy;z-=minZ;
    const rx=x*Math.cos(mapOrbit.yaw)-y*Math.sin(mapOrbit.yaw),ry=x*Math.sin(mapOrbit.yaw)+y*Math.cos(mapOrbit.yaw);
    const vertical=ry*Math.sin(mapOrbit.tilt)+z*Math.cos(mapOrbit.tilt),depth=ry*Math.cos(mapOrbit.tilt)-z*Math.sin(mapOrbit.tilt);
    const scale=260*mapOrbit.zoom/extent/(1+depth/(extent*4));
    return {x:300+rx*scale,y:220-vertical*scale};
  };
  let grid="";const half=extent*.6;
  for(let i=-2;i<=2;i++){const offset=i*half/2;for(const axis of [0,1]){const a=project(cx+(axis?offset:-half),cy+(axis?-half:offset),minZ),b=project(cx+(axis?offset:half),cy+(axis?half:offset),minZ);grid+=`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" stroke="#26424c" stroke-width="1"/>`;}}
  const stride=Math.max(1,Math.ceil(all.length/900));let path="",missing="",known=false,breakNext=true;
  for(let i=0;i<all.length;i++){
    const p=all[i];if(p.fix.segmentStart||p.z===null||(i>0&&p.fix.t-all[i-1].fix.t>MAX_GAP_MS))breakNext=true;
    if(i%stride!==0&&i!==all.length-1)continue;
    const v=project(p.x,p.y,p.z??minZ);
    if(p.z===null){missing+=`M${v.x-3},${v.y}h6M${v.x},${v.y-3}v6`;known=false;continue;}
    path+=`${!known||breakNext?"M":"L"}${v.x.toFixed(1)},${v.y.toFixed(1)} `;known=true;breakNext=false;
  }
  const marker=cursor&&!gap?point(cursor):null,m=marker?project(marker.x,marker.y,marker.z??minZ):null;
  $("track3d").innerHTML=`${grid}<path d="${path}" fill="none" stroke="#7be0c0" stroke-width="3" stroke-linejoin="round"/><path d="${missing}" fill="none" stroke="#f0ba72" stroke-width="2"/>${m?`<circle cx="${m.x}" cy="${m.y}" r="12" fill="#7be0c0" opacity=".18"/><circle cx="${m.x}" cy="${m.y}" r="5" fill="${cursor.alt===null?"#f0ba72":"#ecfff8"}" stroke="#081d27" stroke-width="2"/>`:""}<text x="18" y="340" fill="#a3c6ce" font-size="14" font-family="sans-serif">Drag to orbit · device altitude</text>`;
}

function pauseWebRecording(reason){
  if(watchId!==null){navigator.geolocation.clearWatch(watchId);watchId=null;}
  if(flight.state==="recording"){
    flight.state="paused";
    void putFlight(flight).catch(()=>notify("Could not store the draft on this iPhone."));
    renderFlight();
    if(reason)notify(reason);
  }
}
function beginWatch(){
  if(!window.isSecureContext){pauseWebRecording("Location needs HTTPS. Open the published Soartrace link.");return;}
  if(!navigator.geolocation){pauseWebRecording("This browser does not offer location recording.");return;}
  watchId=navigator.geolocation.watchPosition((position)=>{
    if(flight.state!=="recording")return;
    const c=position.coords,previous=flight.fixes.at(-1),t=Math.round(position.timestamp);
    if(!Number.isFinite(c.latitude)||!Number.isFinite(c.longitude)||Math.abs(c.latitude)>90||Math.abs(c.longitude)>180||previous&&t<=previous.t)return;
    const fix={t,lat:c.latitude,lon:c.longitude,alt:Number.isFinite(c.altitude)?c.altitude:null,accuracy:Number.isFinite(c.accuracy)?c.accuracy:null,altitudeAccuracy:Number.isFinite(c.altitudeAccuracy)?c.altitudeAccuracy:null,groundSpeed:Number.isFinite(c.speed)?c.speed:null,segmentStart:!previous||t-previous.t>MAX_GAP_MS};
    flight.fixes.push(fix);
    replayMs=stats(flight.fixes).seconds*1000;
    void putFlight(flight).catch(()=>notify("Could not store the latest GPS points."));
    $("detail-body").textContent=`${flight.fixes.length.toLocaleString()} fixes · ${stats(flight.fixes).segments} segments · ${stats(flight.fixes).knownAlt} altitude readings.`;
    updateReplay();renderMap();
  },(error)=>{pauseWebRecording(error.code===1?"Location permission was denied. Allow location in Safari settings to record.":`Location paused: ${error.message}`);},{enableHighAccuracy:true,maximumAge:0,timeout:15000});
}
async function startRecording(){
  stopReplay();
  if(!flight.demo&&!flight.saved&&flight.fixes.length&&!confirm("Replace the current unsaved draft? Download it first if you want to keep it."))return;
  if(!flight.demo&&!flight.saved)await removeFlight(flight.id);
  flight={id:crypto.randomUUID(),name:`Flight · ${new Date().toLocaleDateString()}`,createdAt:Date.now(),state:"recording",demo:false,saved:false,ownerId:account.state.user?.id||null,cloudSaved:false,fixes:[]};
  replayMs=0;await putFlight(flight);renderFlight();beginWatch();
}
function pauseOrResume(){
  if(flight.state==="recording"){pauseWebRecording("Recording paused. Keep the app open when you resume.");return;}
  if(flight.state==="paused"){flight.state="recording";void putFlight(flight);renderFlight();beginWatch();}
}
async function stopRecording(){
  if(watchId!==null){navigator.geolocation.clearWatch(watchId);watchId=null;}
  flight.state="ready";await putFlight(flight);replayMs=0;renderFlight();notify("Recording stopped. Review and save this draft.");
}
async function saveRecording(){
  if(flight.fixes.length<2){notify("Record at least two GPS points before saving.");return;}
  flight.saved=true;await putFlight(flight);await loadLibrary();
  if(flight.ownerId){await syncPendingFlights();notify("Flight saved. Cloud sync runs when connected.");}
  else notify("Guest flight kept until its first complete replay. Register to keep it.");
}

function downloadFile(name,type,body){
  const blob=new Blob([body],{type}),url=URL.createObjectURL(blob),link=document.createElement("a");
  link.href=url;link.download=name;document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function safeName(name){return name.toLowerCase().replace(/[^a-z0-9]+/g,"-").replace(/^-|-$/g,"")||"flight";}
function xmlEscape(value){return String(value).replace(/[<>&"']/g,c=>({"<":"&lt;",">":"&gt;","&":"&amp;","\"":"&quot;","'":"&apos;"})[c]);}
function gpxFor(item){
  let segments="",open=false;
  item.fixes.forEach((p,i)=>{if(i===0||p.segmentStart||p.t-item.fixes[i-1].t>MAX_GAP_MS){if(open)segments+="</trkseg>";segments+="<trkseg>";open=true;}segments+=`<trkpt lat="${p.lat}" lon="${p.lon}">${p.alt===null?"":`<ele>${p.alt}</ele>`}<time>${new Date(p.t).toISOString()}</time></trkpt>`;});
  if(open)segments+="</trkseg>";
  return `<?xml version="1.0" encoding="UTF-8"?><gpx version="1.1" creator="Soartrace Web Preview" xmlns="http://www.topografix.com/GPX/1/1"><metadata><desc>${item.source==="gpx"?"Imported GPX altitude":"Device altitude"}; not terrain clearance. ${item.demo?"SIMULATED FLIGHT.":""}</desc></metadata><trk><name>${xmlEscape(item.name)}</name>${segments}</trk></gpx>`;
}
function csvFor(item){return ["time_utc,latitude,longitude,device_altitude_m,horizontal_accuracy_m,vertical_accuracy_m,ground_speed_m_s,segment_start",...item.fixes.map(p=>[new Date(p.t).toISOString(),p.lat,p.lon,p.alt??"",p.accuracy??"",p.altitudeAccuracy??"",p.groundSpeed??"",p.segmentStart?1:0].join(","))].join("\n");}
function exportFlight(item,format){
  const name=safeName(item.name);
  if(format==="gpx")downloadFile(`${name}.gpx`,"application/gpx+xml",gpxFor(item));
  if(format==="csv")downloadFile(`${name}.csv`,"text/csv",csvFor(item));
  if(format==="json")downloadFile(`${name}.json`,"application/json",JSON.stringify({schema:"soartrace/1",id:item.id,name:item.name,createdAt:item.createdAt,demo:item.demo,altitudeReference:item.source==="gpx"?"imported-gpx":"device-reported",fixes:item.fixes},null,2));
  notify("Download started. Check Files or Safari Downloads on your iPhone.");
}
function chooseExport(item){
  const backdrop=document.createElement("div");backdrop.className="dialog-backdrop";
  const panel=document.createElement("div");panel.className="dialog";
  const heading=document.createElement("h2");heading.textContent="Download flight";panel.append(heading);
  for(const format of ["gpx","json","csv"]){const button=document.createElement("button");button.textContent=format.toUpperCase();button.addEventListener("click",()=>{backdrop.remove();exportFlight(item,format);});panel.append(button);}
  const cancel=document.createElement("button");cancel.textContent="Cancel";cancel.addEventListener("click",()=>backdrop.remove());panel.append(cancel);backdrop.append(panel);document.body.append(backdrop);
  backdrop.addEventListener("click",event=>{if(event.target===backdrop)backdrop.remove();});
}
function renderLibrary(){
  $("library-count").textContent=String(library.length);
  $("library-intro-text").textContent=account.state.user?"Your signed-in flights sync to your private account history when online. Guest flights remain on this device until one complete replay. Download a backup to Files.":"Guest flights stay only on this device and disappear after one complete replay. Create an account to keep a private cloud history.";
  const list=$("library-list");list.replaceChildren();
  for(const item of library){
    const card=document.createElement("div");card.className="card flight-item";
    const title=document.createElement("h2");title.textContent=item.name;card.append(title);
    const meta=document.createElement("div");meta.className="flight-meta";meta.textContent=`${new Date(item.createdAt).toLocaleString()} · ${timeLabel(stats(item.fixes).seconds)} · ${item.fixes.length} fixes · ${item.ownerId?(item.cloudSaved?"Cloud saved":item.syncError||"Cloud sync pending"):"One guest replay"}`;card.append(meta);
    const row=document.createElement("div");row.className="button-row";
    const replay=document.createElement("button");replay.className="secondary";replay.textContent="Replay";replay.addEventListener("click",()=>selectFlight(item));row.append(replay);
    if(!item.ownerId&&account.state.user){const keep=document.createElement("button");keep.className="secondary";keep.textContent="Keep in my account";keep.addEventListener("click",()=>void keepGuestFlight(item).catch(error=>notify(error.message)));row.append(keep);}
    const download=document.createElement("button");download.className="secondary";download.textContent="Download";download.addEventListener("click",()=>chooseExport(item));row.append(download);card.append(row);
    const remove=document.createElement("button");remove.className="delete-button";remove.textContent=item.cloudSaved?"Delete flight from account and iPhone":"Delete from this iPhone";remove.addEventListener("click",async()=>{if(!confirm("Delete this flight? Download a backup first if you need it."))return;try{if(item.cloudSaved)await account.deleteFlight(item.id);await removeFlight(item.id);if(flight.id===item.id){flight=demo;replayMs=0;}await loadLibrary();notify("Flight deleted.");}catch(error){notify(`Could not delete: ${error.message}`);}});card.append(remove);
    list.append(card);
  }
}

async function importGpx(file){
  if(!file)return;
  if(flight.state==="recording")throw new Error("Stop the current recording before importing a flight.");
  if(file.size>25*1024*1024)throw new Error("Choose a GPX file smaller than 25 MB.");
  const imported=parseGpxFlight(await file.text(),file.name);
  imported.ownerId=account.state.user?.id||null;imported.cloudSaved=false;
  await putFlight(imported);
  await loadLibrary();
  $("gpx-import-status").textContent=`Imported ${imported.name} with ${imported.fixes.length.toLocaleString()} GPS points.`;
  selectFlight(imported);
  if(imported.ownerId){await syncPendingFlights();notify("GPX imported. Cloud sync runs when connected.");}
  else notify("GPX imported for one guest replay. Sign in to keep it.");
}

async function keepGuestFlight(item){
  if(!account.state.user)throw new Error("Sign in first to keep this flight.");
  item.ownerId=account.state.user.id;item.cloudSaved=false;
  await putFlight(item);await loadLibrary();await syncPendingFlights();
  notify("Flight added to your account. Check its cloud sync status in History.");
}
async function syncPendingFlights(){
  if(syncingCloud||!account.state.user||!account.state.profile||!navigator.onLine)return;
  syncingCloud=true;
  try{
    for(const item of [...library]){
      if(item.ownerId!==account.state.user.id||item.cloudSaved)continue;
      try{await account.saveFlight(item);item.cloudSaved=true;item.syncError=null;}
      catch(error){item.syncError=error.message.includes("quota_exceeded")?"Free cloud limit reached (3 flights)":"Cloud sync pending";}
      await putFlight(item);
    }
  }finally{syncingCloud=false;await loadLibrary();}
}
async function pullCloudFlights(){
  if(!account.state.user||!navigator.onLine)return;
  for(const remote of await account.cloudFlights()){
    const local=await dbAction("readonly",store=>store.get(remote.id));
    if(local){local.cloudSaved=true;local.syncError=null;await putFlight(local);}
    else await putFlight(remote);
  }
  await loadLibrary();
}
async function onAccountChanged(){
  renderAccount();
  const owner=account.state.user?.id||null;
  if(flight.ownerId&&flight.ownerId!==owner){stopReplay();flight=demo;replayMs=0;}
  const changed=loadedAccountId!==owner;
  loadedAccountId=owner;
  await loadLibrary();
  if(changed&&owner&&!account.state.profile)selectTab("account");
  if(changed&&owner){await pullCloudFlights();await syncPendingFlights();}
}

function renderAccount(){
  const {user,profile,status,request,isAdmin}=account.state;
  $("account-guest").classList.toggle("hidden",!!user);
  $("account-signed").classList.toggle("hidden",!user);
  $("admin-area").classList.toggle("hidden",!isAdmin);
  $("account-delete").classList.toggle("hidden",isAdmin);
  $("header-badge").textContent=user?"SIGNED IN":"WEB PREVIEW";
  $("google-sign-in").disabled=!account.state.googleEnabled;
  $("google-sign-in").classList.toggle("hidden",account.state.googleButtonReady);
  $("registration-availability").textContent=!account.state.googleChecked?"Checking whether Google sign-in is ready. Guest replay is open to everyone.":account.state.googleEnabled?"Google sign-in is ready. Your Google email is verified; complete your profile after signing in.":"Google sign-in is being configured. Guest replay is open to everyone in the meantime.";
  if(!user)return;
  $("account-greeting").textContent=profile?`Hello, ${profile.full_name}`:"Complete your profile";
  const premium=status?.pro_until&&Date.parse(status.pro_until)>Date.now();
  $("account-plan").textContent=!profile?"Finish your registration below to activate cloud flight history.":premium?`Premium access until ${new Date(status.pro_until).toLocaleDateString()}. ${status.count} of ${status.pro_limit} cloud flights used.`:`Free account: ${status?.count??0} of ${status?.free_limit??3} cloud flights used.`;
  $("account-profile-note").textContent=profile?`Registered as ${profile.email}. Your flight history belongs to this account.`:"Save your name and country to activate cloud flight history.";
  $("profile-name").value=profile?.full_name||user.user_metadata?.full_name?.slice(0,80)||user.user_metadata?.name?.slice(0,80)||"";
  $("profile-country").value=profile?.country||"";
  $("profile-phone").value=profile?.phone||"";
  $("premium-area").classList.toggle("hidden",!!premium||isAdmin);
  $("premium-request").disabled=!profile||!!request;
  $("premium-status").textContent=request?.status==="pending"?"Your request is waiting for approval.":request?.status==="declined"?"Your request was declined. Contact the club owner if you need access.":"Premium access is granted by the club owner, at no charge.";
  if(isAdmin)void renderAdmin().catch(error=>{$("account-status").textContent=`Could not load members: ${error.message}`;});
}
async function renderAdmin(){
  const members=await account.adminDirectory(),list=$("admin-list");list.replaceChildren();
  if(!members.length){list.textContent="No registered members yet.";return;}
  for(const member of members){
    const card=document.createElement("div");card.className="member-row";
    const name=document.createElement("strong");name.textContent=member.full_name;card.append(name);
    const detail=document.createElement("small");detail.textContent=`${member.email} · ${member.country}${member.phone?` · ${member.phone}`:""}`;card.append(detail);
    const active=member.pro_until&&Date.parse(member.pro_until)>Date.now();
    const status=document.createElement("small");status.textContent=active?`Premium until ${new Date(member.pro_until).toLocaleDateString()}`:member.request?.status==="pending"?"Premium requested":"Free account";card.append(status);
    const button=document.createElement("button");button.className="secondary";button.textContent=active?"Revoke premium":"Approve premium for one year";
    button.addEventListener("click",()=>void account.setPremium(member.owner_id,!active).then(()=>renderAdmin()).catch(error=>notify(error.message)));card.append(button);
    list.append(card);
  }
}

function setupEvents(){
  document.querySelectorAll(".tabbar button").forEach(button=>button.addEventListener("click",()=>selectTab(button.dataset.tab)));
  $("google-sign-in").addEventListener("click",()=>{$("account-status").textContent="Opening Google sign-in…";void account.signInWithGoogle().catch(error=>$("account-status").textContent=error.message);});
  $("account-login-form").addEventListener("submit",event=>{event.preventDefault();$("account-status").textContent="Signing in…";void account.signIn($("login-email").value,$("login-password").value).then(()=>{$("account-status").textContent="Signed in. Your history is ready.";selectTab("library");}).catch(error=>$("account-status").textContent=error.message);});
  $("account-email-link").addEventListener("click",()=>void account.sendLink($("login-email").value).then(()=>$("account-status").textContent="Check your email for the sign-in link. Open it in Safari, then set a password in Account.").catch(error=>$("account-status").textContent=error.message));
  $("account-profile-form").addEventListener("submit",event=>{event.preventDefault();$("account-status").textContent="Saving registration…";void account.saveProfile({full_name:$("profile-name").value,country:$("profile-country").value,phone:$("profile-phone").value}).then(()=>{$("account-status").textContent=account.state.profile?"Registration complete. Cloud flight history is ready.":"Profile could not be confirmed. Please try again.";if(account.state.profile)void syncPendingFlights();}).catch(error=>$("account-status").textContent=error.message);});
  $("account-password-form").addEventListener("submit",event=>{event.preventDefault();void account.setPassword($("profile-password").value).then(()=>{$("profile-password").value="";$("account-status").textContent="Password saved. You can sign in from the Home Screen app.";}).catch(error=>$("account-status").textContent=error.message);});
  $("account-refresh").addEventListener("click",()=>void account.refresh().then(pullCloudFlights).then(syncPendingFlights).then(()=>notify("Flight history refreshed.")).catch(error=>notify(error.message)));
  $("account-sign-out").addEventListener("click",()=>void account.signOut().then(()=>notify("Signed out. Account flights are hidden on this device.")).catch(error=>notify(error.message)));
  $("account-delete").addEventListener("click",()=>{if(!confirm("Permanently delete your account and cloud flights? Download backups first. This cannot be undone."))return;void account.deleteAccount().then(async owner=>{const all=await dbAction("readonly",store=>store.getAll());for(const item of all)if(item.ownerId===owner)await removeFlight(item.id);flight=demo;await loadLibrary();notify("Account and cloud history deleted.");}).catch(error=>notify(error.message));});
  $("premium-request").addEventListener("click",()=>void account.requestPremium().then(()=>notify("Premium request sent to the club owner.")).catch(error=>notify(error.message)));
  window.addEventListener("online",()=>void pullCloudFlights().then(syncPendingFlights).catch(()=>{}));
  document.querySelectorAll(".view-button").forEach(button=>button.addEventListener("click",()=>{view=button.dataset.view;document.querySelectorAll(".view-button").forEach(b=>b.classList.toggle("active",b===button));renderMap();}));
  $("replay-toggle").addEventListener("click",toggleReplay);
  $("replay-speed").addEventListener("click",()=>{replaySpeed=replaySpeed===1?8:replaySpeed===8?32:1;$("replay-speed").textContent=`${replaySpeed}×`;});
  $("replay-position").addEventListener("input",event=>{stopReplay();replayMs=Number(event.target.value)*1000;updateReplay();});
  $("record-start").addEventListener("click",()=>void startRecording().catch(error=>notify(`Could not start recording: ${error.message}`)));
  $("record-pause").addEventListener("click",pauseOrResume);
  $("record-stop").addEventListener("click",()=>void stopRecording().catch(error=>notify(`Could not stop: ${error.message}`)));
  $("record-save").addEventListener("click",()=>void saveRecording().catch(error=>notify(`Could not save: ${error.message}`)));
  $("record-download").addEventListener("click",()=>chooseExport(flight));
  $("gpx-import-button").addEventListener("click",()=>$("gpx-file").click());
  $("gpx-file").addEventListener("change",event=>{const file=event.target.files?.[0];event.target.value="";void importGpx(file).catch(error=>{$("gpx-import-status").textContent=error.message;notify(error.message);});});
  $("google-key-save").addEventListener("click",()=>{const key=$("google-key").value.trim();if(key.length<20){notify("Paste a valid demo key first.");return;}localStorage.setItem(GOOGLE_KEY_NAME,key);$("google-key").value="";notify("Key saved on this iPhone. Choose Satellite or Google 3D.");if(view==="satellite"||view==="google3d")renderMap();});
  $("google-key-clear").addEventListener("click",()=>{localStorage.removeItem(GOOGLE_KEY_NAME);$("google-key").value="";notify("Google key removed from this iPhone.");if(view==="satellite"||view==="google3d")renderMap();});
  document.addEventListener("visibilitychange",()=>{if(document.hidden&&flight.state==="recording")pauseWebRecording("The web recorder paused when the app left the screen. Resume while it stays open.");});
  let drag=null;const svg=$("track3d");
  svg.addEventListener("pointerdown",event=>{drag={x:event.clientX,y:event.clientY,yaw:mapOrbit.yaw,tilt:mapOrbit.tilt};svg.setPointerCapture(event.pointerId);});
  svg.addEventListener("pointermove",event=>{if(!drag)return;mapOrbit.yaw=drag.yaw+(event.clientX-drag.x)*.008;mapOrbit.tilt=Math.max(.2,Math.min(1.4,drag.tilt+(event.clientY-drag.y)*.006));const position=flight.fixes.length?sampleAt(flight.fixes,flight.fixes[0].t+replayMs):{fix:null,gap:false};renderTrack3d(position.fix,position.gap);});
  svg.addEventListener("pointerup",()=>drag=null);svg.addEventListener("pointercancel",()=>drag=null);
}
async function init(){
  setupEvents();renderFlight();
  try{await loadLibrary();}catch(error){notify("Local flight storage is unavailable in this browser.");}
  try{await account.init(()=>void onAccountChanged().catch(error=>notify(`Account history unavailable: ${error.message}`)));}catch(error){$("account-status").textContent=`Account connection unavailable: ${error.message}`;}
  if("serviceWorker" in navigator&&window.isSecureContext)navigator.serviceWorker.register("./sw.js").catch(()=>{});
}
void init();
