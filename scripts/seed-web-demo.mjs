import {seedDirectoryFixture} from './seed-directory-fixture.mjs';
import { randomUUID,randomBytes,createHash } from 'node:crypto';
import {hashPassword}from'../src/auth/passwords.mjs';
import { createService } from '../src/db/service.mjs';
import { createBusinessService } from '../src/db/business-service.mjs';

// Only called before listening, in the existing fresh local-cluster lifecycle.
// These names are examples; no passenger/association/permit/position is real.
export async function seedWebDemo(db,pool) {
  const users={};
  for(const label of ['catalog','passenger','admin','reviewer','adminH','adminU','adminR','terminal0','operativo0','operativo1',...Array.from({length:8},(_,i)=>'driver'+i)]) {
    const id=randomUUID(),token=randomBytes(32).toString('hex');users[label]={id,token};
    await db.query('INSERT INTO nexo.users VALUES($1,$2)',[id,'FICTICIO-WEB-'+label]);
    await db.query("INSERT INTO nexo.sessions VALUES($1,$2,clock_timestamp()+interval '1 hour',NULL)",[createHash('sha256').update(token).digest('hex'),id]);
  }
  await db.query('INSERT INTO nexo.operation_reviewers VALUES($1)',[users.reviewer.id]);
  const catalog=randomUUID(),department=randomUUID(),province=randomUUID(),municipalities=Array.from({length:3},randomUUID);
  await db.query("INSERT INTO nexo.geo_catalogs VALUES($1,'LABORATORIO FICTICIO — no oficial','web-1','Fixture sintética para ejercitar el contrato de consulta; no fuente oficial','VERIFIED','ACTIVE')",[catalog]);
  await db.query("INSERT INTO nexo.departments VALUES($1,$2,'LAB-TJ','Tarija (ejemplo)')",[department,catalog]);
  await db.query("INSERT INTO nexo.provinces VALUES($1,$2,$3,'LAB-GC','Gran Chaco (ejemplo)')",[province,catalog,department]);
  for(const [i,name]of ['Yacuiba','Villa Montes','Tarija'].entries())await db.query('INSERT INTO nexo.municipalities VALUES($1,$2,$3,$4,$5)',[municipalities[i],catalog,province,'LAB-M'+i,name+' (ejemplo)']);
  const localities={};
  for(const [code,name,municipality]of [['yacuiba','Yacuiba',0],['villa','Villa Montes',1],['palmar','Palmar de prueba',0],['paso','Paso del Chaco de prueba',0],['tarija','Tarija',2],['jose1','San José',0],['jose2','San José',1]]) {
    localities[code]=randomUUID();await db.query('INSERT INTO nexo.localities VALUES($1,$2,$3,$4,$5)',[localities[code],catalog,municipalities[municipality],'LAB-'+code,name]);
  }
  const core=createService(pool),business=createBusinessService(pool),runs=[];
  const acceptPending=async(token,k,id,accept)=>{const row=(await db.query('SELECT status FROM nexo.bookings WHERE id=$1',[id])).rows[0];if(row.status==='HELD')return core.respond(token,k,id,accept);if(row.status!=='CONFIRMED')throw new Error('INVALID_DEMO_ASSIGNMENT');};
  const names=['Horizonte del Chaco','Unión del Sur','Camino del Valle'];
  for(let n=0;n<3;n++) {
    const association=randomUUID(),route=randomUUID();
    await db.query("INSERT INTO nexo.associations(id,name,adherence_status,operating_status)VALUES($1,$2,'ADHERED','OPERATING')",[association,names[n]+' · ficticia']);
    await db.query("INSERT INTO nexo.memberships VALUES($1,$2,'ASSOCIATION_ADMIN',true)",[association,users.admin.id]);
    await db.query("INSERT INTO nexo.routes(id,association_id,name,direction,version,stop_count,origin_code,destination_code,catalog_id,origin_locality_id,destination_locality_id)VALUES($1,$2,'Yacuiba → Villa Montes','OUT',1,4,'LAB-Y','LAB-V',$3,$4,$5)",[route,association,catalog,localities.yacuiba,localities.villa]);
    for(const [index,[name,locality]]of [['Terminal de Yacuiba (ficticia)',localities.yacuiba],['Parada Palmar (ficticia)',localities.palmar],['Parada Paso del Chaco (ficticia)',localities.paso],['Terminal Villa Montes (ficticia)',localities.villa]].entries())await db.query('INSERT INTO nexo.stops(association_id,route_id,stop_index,name,catalog_id,locality_id)VALUES($1,$2,$3,$4,$5,$6)',[association,route,index,name,catalog,locality]);
    await db.query("INSERT INTO nexo.route_authorizations(association_id,route_id,issuer,reference,status,valid_from,valid_until,requested_by,reviewed_by,review_reason)VALUES($1,$2,'Emisor ficticio','SIMULACIÓN SIN VALIDEZ LEGAL','VERIFIED',clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 day',$3,$4,'Permiso ficticio de laboratorio')",[association,route,users.admin.id,users.reviewer.id]);
    for(let from=0;from<3;from++)for(let to=from+1;to<4;to++)await db.query("INSERT INTO nexo.fares(association_id,route_id,from_stop,to_stop,express,version,amount_bob,valid_from)VALUES($1,$2,$3,$4,false,1,$5,clock_timestamp()-interval '1 hour')",[association,route,from,to,(to-from)*10+5+n*5]);
    if(process.env.NEXO_WEB_JOURNEY_FIXTURE==='1')for(let from=0;from<3;from++)for(let to=from+1;to<4;to++)await db.query("INSERT INTO nexo.fares(association_id,route_id,from_stop,to_stop,express,version,amount_bob,valid_from)VALUES($1,$2,$3,$4,true,1,$5,clock_timestamp()-interval '1 hour')",[association,route,from,to,120+n*30]);
    const trips=[];
    for(let j=0;j<(n===0?3:1);j++){
      const driver=users['driver'+(n===0?j:n+2)],vehicle=randomUUID(),trip=randomUUID();
      await db.query("INSERT INTO nexo.memberships VALUES($1,$2,'DRIVER',true)",[association,driver.id]);
      await db.query('INSERT INTO nexo.vehicles(id,association_id,label)VALUES($1,$2,$3)',[vehicle,association,'FICTICIO-WEB-'+n+'-'+j]);
      await db.query('INSERT INTO nexo.trips(id,association_id,route_id,vehicle_id,driver_id,position_no)VALUES($1,$2,$3,$4,$5,$6)',[trip,association,route,vehicle,driver.id,j+1]);trips.push({id:trip,driver});
    }
    runs.push({association,route,trips});
    await business.closure(users.admin.token,randomUUID(),'association-contact',{associationId:association,contactCode:'LAB-TERMINAL-'+n,confirmed:true});
  }
  const reserve=async(run,trip,seats,from=0,to=3,actor=users.passenger)=>{
    const g=await core.reserve(actor.token,randomUUID(),{routeId:run.route,from,to,seats,parts:[{tripId:trip.id,seats}]});
    if(g.status!=='CONFIRMED')for(const id of g.bookingIds)await acceptPending(trip.driver.token,randomUUID(),id,true);return g;
  };
  const a=runs[0];await reserve(a,a.trips[0],4,0,3,users.terminal0);const filler=await reserve(a,a.trips[0],2);
  await reserve(a,a.trips[1],2,0,1);await reserve(a,a.trips[1],4,1,3);
  await core.cancel(users.passenger.token,randomUUID(),filler.bookingIds[0]);
  const moving=await reserve(a,a.trips[2],6,0,1);await core.depart(a.trips[2].driver.token,randomUUID(),a.trips[2].id);
  await business.movement(a.trips[2].driver.token,randomUUID(),moving.bookingIds[0],'BOARD');
  await core.progress(a.trips[2].driver.token,randomUUID(),a.trips[2].id,1);
  await business.movement(a.trips[2].driver.token,randomUUID(),moving.bookingIds[0],'ALIGHT');
  const pickup=await business.closure(users.passenger.token,randomUUID(),'reserve-enroute',{tripId:a.trips[2].id,routeId:a.route,from:1,to:3,seats:2});
  await acceptPending(a.trips[2].driver.token,randomUUID(),pickup.bookingId,true);
  await reserve(runs[1],runs[1].trips[0],2);
  await business.closure(users.admin.token,randomUUID(),'route-condition',{routeId:runs[1].route,state:'DESVIO',reason:'BLOCKADE',description:'Desvío de prueba declarado por la asociación. Confirmar las condiciones antes de viajar.',affectedStops:[],confirmed:true});
  await business.closure(users.admin.token,randomUUID(),'route-condition',{routeId:runs[2].route,state:'SUSPENDIDA',reason:'LANDSLIDE',description:'Salida suspendida en esta simulación. La asociación mantiene atención administrativa.',affectedStops:[],confirmed:true});
  // A second route in the same association deliberately has different conditions.
  const extra=randomUUID();await db.query("INSERT INTO nexo.routes(id,association_id,name,direction,version,stop_count,origin_code,destination_code,catalog_id,origin_locality_id,destination_locality_id)VALUES($1,$2,'Alternativa de prueba','OUT',1,2,'LAB-Y2','LAB-V2',$3,$4,$5)",[extra,a.association,catalog,localities.yacuiba,localities.villa]);
  for(const[index,name]of ['Terminal alternativa (ficticia)','Destino alternativo (ficticio)'].entries())await db.query('INSERT INTO nexo.stops(association_id,route_id,stop_index,name,catalog_id,locality_id)VALUES($1,$2,$3,$4,$5,$6)',[a.association,extra,index,name,catalog,index?localities.villa:localities.yacuiba]);
  await db.query("INSERT INTO nexo.route_authorizations(association_id,route_id,issuer,reference,status,valid_from,valid_until,requested_by,reviewed_by,review_reason)VALUES($1,$2,'Emisor ficticio','ALTERNATIVA FICTICIA','VERIFIED',clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 day',$3,$4,'Ejemplo')",[a.association,extra,users.admin.id,users.reviewer.id]);
  await business.closure(users.admin.token,randomUUID(),'route-condition',{routeId:extra,state:'SUSPENDIDA',reason:'LANDSLIDE',description:'Solo la ruta alternativa está suspendida en esta simulación.',affectedStops:[],confirmed:true});
  // Explicit synthetic point types, never inferred from a name or GPS.
  for(const run of runs)for(let index=0;index<4;index++)await db.query('INSERT INTO nexo.web_point_profiles VALUES($1,$2,$3,$4,$5)',[run.association,run.route,index,['TERMINAL','URBAN','ROAD','TERMINAL'][index],index===1]);
  for(const[label,run]of [['adminH',runs[0]],['adminU',runs[1]]]){
    await db.query("INSERT INTO nexo.memberships VALUES($1,$2,'ASSOCIATION_ADMIN',true)",[run.association,users[label].id]);
    await db.query('SELECT nexo.configure_admin_scope($1,$2,$3,true)',[users[label].id,run.association,[run.route]]);
  }
  const vehicle=randomUUID(),operationalTrip={id:randomUUID(),driver:users.driver5};
  await db.query("INSERT INTO nexo.memberships VALUES($1,$2,'DRIVER',true)",[a.association,users.driver5.id]);
  await db.query('INSERT INTO nexo.vehicles(id,association_id,label)VALUES($1,$2,$3)',[vehicle,a.association,'FICTICIO-OPERATIVO']);
  await db.query('INSERT INTO nexo.trips(id,association_id,route_id,vehicle_id,driver_id,position_no)VALUES($1,$2,$3,$4,$5,4)',[operationalTrip.id,a.association,a.route,vehicle,users.driver5.id]);
  // Temporarily fill earlier compatible units through native RPCs, then restore them.
  const blockers=[await reserve(a,a.trips[0],2),await reserve(a,a.trips[1],2,1,3)];
  const terminalGroup=await reserve(a,operationalTrip,4,0,3,users.operativo0),urbanGroup=await reserve(a,operationalTrip,2,1,3,users.operativo1);
  for(const g of blockers)await core.cancel(users.passenger.token,randomUUID(),g.bookingIds[0]);
  // Available replacement units at the two authorized endpoints. Existing queue
  // entries, reservations and public Yacuiba→Tarija empty result remain unchanged.
  const reverse=randomUUID();
  await db.query("INSERT INTO nexo.routes(id,association_id,name,direction,version,stop_count,origin_code,destination_code,catalog_id,origin_locality_id,destination_locality_id)VALUES($1,$2,'Villa Montes → Yacuiba','IN',1,4,'LAB-V','LAB-Y',$3,$4,$5)",[reverse,a.association,catalog,localities.villa,localities.yacuiba]);
  for(const[index,[name,locality]]of [['Terminal Villa Montes (ficticia)',localities.villa],['Parada Paso del Chaco (ficticia)',localities.paso],['Parada Palmar (ficticia)',localities.palmar],['Terminal de Yacuiba (ficticia)',localities.yacuiba]].entries()){
   await db.query('INSERT INTO nexo.stops(association_id,route_id,stop_index,name,catalog_id,locality_id)VALUES($1,$2,$3,$4,$5,$6)',[a.association,reverse,index,name,catalog,locality]);
   await db.query('INSERT INTO nexo.web_point_profiles VALUES($1,$2,$3,$4,$5)',[a.association,reverse,index,['TERMINAL','ROAD','URBAN','TERMINAL'][index],index===2]);
  }
  await db.query("INSERT INTO nexo.route_authorizations(association_id,route_id,issuer,reference,status,valid_from,valid_until,requested_by,reviewed_by,review_reason)VALUES($1,$2,'Emisor ficticio','RETORNO SOLO LABORATORIO','VERIFIED',clock_timestamp()-interval '1 hour',clock_timestamp()+interval '1 day',$3,$4,'Permiso ficticio de retorno')",[a.association,reverse,users.admin.id,users.reviewer.id]);
  for(const[index,[route,label,position]]of [[a.route,'FICTICIO-RESCATE-ORIGEN',5],[reverse,'FICTICIO-RESCATE-DESTINO',1]].entries()){
   const driver=users['driver'+(6+index)],v=randomUUID();await db.query("INSERT INTO nexo.memberships VALUES($1,$2,'DRIVER',true)",[a.association,driver.id]);
   await db.query('INSERT INTO nexo.vehicles(id,association_id,label)VALUES($1,$2,$3)',[v,a.association,label]);
   await db.query('INSERT INTO nexo.trips(id,association_id,route_id,vehicle_id,driver_id,position_no)VALUES($1,$2,$3,$4,$5,$6)',[randomUUID(),a.association,route,v,driver.id,position]);
  }
  await db.query("INSERT INTO nexo.memberships VALUES($1,$2,'ASSOCIATION_ADMIN',true)",[a.association,users.adminR.id]);
  await db.query('SELECT nexo.configure_admin_scope($1,$2,$3,true)',[users.adminR.id,a.association,[a.route,reverse]]);
  const scenario=process.env.NEXO_WEB_RECOVERY_SCENARIO??'DEFAULT';
  if(!['DEFAULT','URBAN','ROAD','ROAD_NO_FREE'].includes(scenario))throw new Error('INVALID_LOCAL_RECOVERY_FIXTURE');
  if(scenario!=='DEFAULT'){
   await business.terminalObservation(users.admin.token,randomUUID(),terminalGroup.bookingIds[0],null,'BOARD',4,3,true);
   await business.beginUrban(users.driver5.token,randomUUID(),operationalTrip.id,1,true);
   if(scenario==='ROAD'||scenario==='ROAD_NO_FREE'){
    await core.progress(users.driver5.token,randomUUID(),operationalTrip.id,1);
    await business.terminalObservation(users.driver5.token,randomUUID(),urbanGroup.bookingIds[0],null,'BOARD',2,3,true);
    const op=await business.operationalStatus(users.driver5.token,operationalTrip.id);
    await business.fleetCommand(users.driver5.token,randomUUID(),operationalTrip.id,op.version,'MAIN_START',null,null,true);
    await core.progress(users.driver5.token,randomUUID(),operationalTrip.id,2);
    if(scenario==='ROAD_NO_FREE')for(const label of ['driver6','driver7']){
     const trip=(await db.query('SELECT id FROM nexo.trips WHERE driver_id=$1',[users[label].id])).rows[0];
     await business.terminalImpediment(users[label].token,randomUUID(),trip.id,'REPORT','MECHANICAL_FAILURE',true);
    }
   }
  }
  if(process.env.NEXO_WEB_ADMIN_FIXTURE==='1'){
   // Additional fictitious history only for the administrative pagination laboratory.
   for(let i=0;i<65;i++){
    const g=await core.reserve(users.terminal0.token,randomUUID(),{routeId:a.route,from:0,to:3,seats:1,parts:[{tripId:a.trips[0].id,seats:1}]});
    await core.cancel(users.terminal0.token,randomUUID(),g.bookingIds[0]);
   }
   const fresh=await core.reserve(users.terminal0.token,randomUUID(),{routeId:a.route,from:0,to:3,seats:1,parts:[{tripId:a.trips[0].id,seats:1}]});
   await acceptPending(users.driver0.token,randomUUID(),fresh.bookingIds[0],true);
   await business.closure(users.adminH.token,randomUUID(),'route-condition',{routeId:a.route,state:'NORMAL',reason:'NORMAL',description:'Condiciones ficticias para revisión administrativa',affectedStops:[],confirmed:true});
  }
  if(process.env.NEXO_WEB_JOURNEY_FIXTURE==='1'){
   // Make splitting genuinely useful: no queued whole-group alternative in this lab.
   while((await db.query("SELECT 1 FROM nexo.trips WHERE route_id=$1 AND status='QUEUED' AND nexo.fits(id,0,3,4) LIMIT 1",[a.route])).rowCount){
    const g=await core.reserve(users.passenger.token,randomUUID(),{routeId:a.route,from:0,to:3,seats:4});
    const b=(await db.query('SELECT trip_id FROM nexo.bookings WHERE id=$1',[g.bookingIds[0]])).rows[0];
    const t=(await db.query('SELECT driver_id FROM nexo.trips WHERE id=$1',[b.trip_id])).rows[0];const driver=Object.values(users).find(u=>u.id===t.driver_id);await acceptPending(driver.token,randomUUID(),g.bookingIds[0],true);
   }
   for(const b of(await db.query("SELECT id FROM nexo.bookings WHERE route_id=$1 AND passenger_id=$2 AND status='CONFIRMED'",[runs[1].route,users.passenger.id])).rows)await core.cancel(users.passenger.token,randomUUID(),b.id);
  }
  if(process.env.NEXO_WEB_ADMIN_DIRECTORY_FIXTURE==='1'){
   const ids=await seedDirectoryFixture(db,a.association,a.route);
   // Trusted, pre-listener fixture only. The history traversal suite alone
   // needs these acts. One setup transaction avoids 52 runtime connection,
   // authority-bootstrap and commit round trips; each native act still checks
   // actor/safety and appends its real immutable event.
   if(process.env.NEXO_WEB_DRIVER_HISTORY_FIXTURE==='1'){
    await db.query('BEGIN ISOLATION LEVEL READ COMMITTED');
    try{
     await db.query("SELECT set_config('nexo.session_token',$1,true)",[users.admin.token]);
     await db.query("SET LOCAL lock_timeout='10s';SET LOCAL statement_timeout='15s'");
     for(let i=0;i<52;i++)await db.query('SELECT nexo.set_driver_membership($1,$2,$3,$4)',[a.association,ids.drivers[2],i%2===1,'Historial ficticio previo del laboratorio']);
     await db.query('COMMIT');
    }catch(e){await db.query('ROLLBACK');throw e;}
   }
   const empty=randomUUID();await db.query("INSERT INTO nexo.associations(id,name)VALUES($1,'FICTICIO-DIRECTORIO-SIN-REGISTROS')",[empty]);await db.query("INSERT INTO nexo.memberships VALUES($1,$2,'ASSOCIATION_ADMIN',true)",[empty,users.admin.id]);
  }
  // The legacy access-control E2E now uses a historical, empty-custody service.
  // Revocation during an active service is forbidden by 035 and tested separately.
  if(process.env.NEXO_WEB_CARE_ACCOUNTS_FIXTURE==='1')await db.query("UPDATE nexo.trips SET status='COMPLETED',current_stop=3 WHERE id=$1",[operationalTrip.id]);
  const accounts={};
  // 11A: 'admin' (full association administrator, no route limits) is always exported so the demo can show
  // the staffless schedule and the simulated reconciliation. A Set keeps fixtures that already add it unique.
  for(const label of new Set([...Array.from({length:10},(_,i)=>'viajero'+i),...Array.from({length:8},(_,i)=>'driver'+i),'adminH','adminU','adminR','terminal0','operativo0','operativo1',...(process.env.NEXO_WEB_PLATFORM_FIXTURE==='1'?['platform','candidate1','candidate2','admin','reviewer']:process.env.NEXO_WEB_ADMIN_DIRECTORY_FIXTURE==='1'?['admin','reviewer']:(process.env.NEXO_WEB_CARE_ACCOUNTS_FIXTURE==='1'||process.env.NEXO_WEB_DRIVER_WALK_IN_FIXTURE==='1')?['admin']:[]),'admin'])){
    const password=randomBytes(24).toString('base64url'),login='lab-'+label.toLowerCase();
    const user=users[label]?.id??randomUUID();if(!users[label])await db.query('INSERT INTO nexo.users VALUES($1,$2)',[user,'FICTICIO-WEB-'+label]);
    await db.query('INSERT INTO nexo.identity_accounts(user_id,login_key,password_hash)VALUES($1,$2,$3)',[user,login,await hashPassword(password)]);
    accounts[label]={login,password};
  }
  if(process.env.NEXO_WEB_PLATFORM_FIXTURE==='1'){
   // Installer-only synthetic authority. No owner/provisioner survives setup.
   const row=(await db.query('SELECT user_id,password_hash FROM nexo.identity_accounts WHERE login_key=$1',[accounts.platform.login])).rows[0];
   // Bootstrap creates a separate unique identity, never elevates public signup.
   const platformId=(await db.query('SELECT nexo.bootstrap_platform($1,$2,$3,true)AS id',['lab-platform-owner',row.password_hash,'Inicialización explícita del laboratorio E2E'])).rows[0].id;
   accounts.platform.login='lab-platform-owner';
   for(const[label,code]of[['candidate1','LAB-ADMIN-UNO'],['candidate2','LAB-ADMIN-DOS']]){
    const id=(await db.query('SELECT user_id FROM nexo.identity_accounts WHERE login_key=$1',[accounts[label].login])).rows[0].user_id;
    await db.query('SELECT nexo.platform_verify_identity($1,$2,$3,true)',[id,code,'Atestación ficticia del laboratorio']);
   }
   const token=randomBytes(32).toString('hex');await db.query("INSERT INTO nexo.sessions VALUES($1,$2,clock_timestamp()+interval '1 hour',NULL)",[createHash('sha256').update(token).digest('hex'),platformId]);
   // Real native review acts, in one pre-listener setup transaction. No fake audit.
   if(process.env.NEXO_WEB_PLATFORM_HISTORY_FIXTURE==='1'){
    await db.query('BEGIN');try{await db.query("SELECT set_config('nexo.session_token',$1,true)",[token]);for(let i=0;i<52;i++){
     const rev=(await db.query('SELECT nexo.platform_revision($1)AS r',[runs[0].association])).rows[0].r;
     await db.query('SELECT nexo.web_platform_command($1,$2)',[randomUUID(),{kind:'STATE_REVIEW',associationId:runs[0].association,revision:rev,reason:'Revisión histórica ficticia '+i,confirmed:true}]);
    }await db.query('COMMIT');}catch(e){await db.query('ROLLBACK');throw e;}
   }
  }
  if(process.env.NEXO_WEB_FLEET_FIXTURE==='1'){
   // Installer-only fixtures, native audited requests, before any listener exists.
   const association=runs[0].association,hash=await hashPassword(randomBytes(32).toString('base64url'));
   await db.query('BEGIN');try{
    await db.query("SELECT set_config('nexo.session_token',$1,true)",[users.admin.token]);
    for(let i=0;i<52;i++){
     const code='LAB-SEED-'+String(i).padStart(3,'0'),id=(await db.query('SELECT nexo.register_identity($1,$2)AS id',['lab-fleet-seed-'+i,hash])).rows[0].id;
     await db.query("SELECT nexo.platform_verify_identity($1,$2,'Atestación de fixture ficticio',true)",[id,code]);
     for(const kind of ['REQUEST_DRIVER','REQUEST_VEHICLE']){
      const revision=(await db.query('SELECT nexo.fleet_revision($1)AS r',[association])).rows[0].r;
      await db.query('SELECT nexo.web_fleet_command($1,$2)',[randomUUID(),{kind,associationId:association,revision,reason:'Solicitud histórica ficticia '+i,confirmed:true,...(kind==='REQUEST_DRIVER'?{identityCode:code}:{vehicleCode:code,vehicleType:'VAGONETA_6',capacity:6})}]);
     }
    }await db.query('COMMIT');
   }catch(e){await db.query('ROLLBACK');throw e;}
  }
  if(process.env.NEXO_WEB_ROUTE_CONFIG_FIXTURE==='1'){
   const association=runs[0].association,route=runs[0].route;
   const ends=(await db.query('SELECT origin_locality_id a,destination_locality_id b FROM nexo.routes WHERE id=$1',[route])).rows[0];
   const predecessor=(await db.query('SELECT id FROM nexo.new_request_fares WHERE route_id=$1 AND from_stop=0 AND to_stop=3 AND NOT express AND valid_from<=clock_timestamp()AND(valid_until IS NULL OR valid_until>clock_timestamp())',[route])).rows[0].id;
   await db.query('BEGIN');try{await db.query("SELECT set_config('nexo.session_token',$1,true)",[users.admin.token]);
    for(let i=0;i<52;i++)for(const kind of ['ROUTE','FARE']){
     const revision=(await db.query('SELECT nexo.config_revision($1)AS r',[association])).rows[0].r;
     const spec=kind==='ROUTE'?{name:'LAB-HISTORIA-'+i,direction:'OUT',originId:ends.a,destinationId:ends.b,points:[]}:{from:0,to:3,express:false,amountBOB:'15.00',validFrom:null,validUntil:null,replaceFareId:predecessor};
     await db.query('SELECT nexo.web_config_command($1,$2)',[randomUUID(),{kind:'CREATE_'+kind,associationId:association,...(kind==='FARE'?{routeId:route}:{}),revision,spec,reason:'Borrador histórico ficticio '+i,confirmed:true}]);
    }await db.query('COMMIT');
   }catch(e){await db.query('ROLLBACK');throw e;}
  }
  return {catalogToken:users.catalog.token,accounts};
}
