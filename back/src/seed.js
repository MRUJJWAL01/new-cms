import bcrypt from 'bcryptjs';
import { connectDB, disconnectDB, db } from './config/db.js';
import env from './config/env.js';
import logs from './config/logger.js';
import { importClientWorkbooks } from './importClientWorkbooks.js';

if (env.nodeEnv === 'production' && process.env.ALLOW_PRODUCTION_SEED !== 'true') throw new Error('Seed is disabled in production. Set ALLOW_PRODUCTION_SEED=true only for the intentional initial bootstrap.');

const adminEmail=(process.env.SEED_ADMIN_EMAIL||'admin@canteen.local').toLowerCase();
const adminPassword=process.env.SEED_ADMIN_PASSWORD||'Admin@12345';
const managerEmail=(process.env.SEED_MANAGER_EMAIL||'manager@canteen.local').toLowerCase();
const managerPassword=process.env.SEED_MANAGER_PASSWORD||'Manager@12345';
const seededCode='KF-HINDALCO-IMPORT';

await connectDB();
try {
  const [adminHash,managerHash]=await Promise.all([bcrypt.hash(adminPassword,env.bcryptRounds),bcrypt.hash(managerPassword,env.bcryptRounds)]);
  const admin=await db.user.upsert({where:{email:adminEmail},update:{name:'Krishna Facility Admin',passwordHash:adminHash,role:'MASTER_ADMIN',status:'ACTIVE',mustChangePassword:false},create:{name:'Krishna Facility Admin',email:adminEmail,passwordHash:adminHash,role:'MASTER_ADMIN',status:'ACTIVE',mustChangePassword:false}});
  let canteen=await db.canteen.findFirst({where:{code:seededCode}});
  if(!canteen)canteen=await db.canteen.create({data:{code:seededCode,name:'Krishna Facility — Hindalco Historical Data',companyName:'Krishna Facility',siteName:'Hindalco Mahan',location:'Hindalco Mahan',status:'ACTIVE'}});
  const manager=await db.user.upsert({where:{email:managerEmail},update:{name:'Hindalco Canteen Manager',mobile:null,passwordHash:managerHash,role:'CANTEEN_MANAGER',status:'ACTIVE',mustChangePassword:true,passwordChangedAt:null},create:{name:'Hindalco Canteen Manager',email:managerEmail,passwordHash:managerHash,role:'CANTEEN_MANAGER',status:'ACTIVE',mustChangePassword:true,passwordChangedAt:null}});
  await db.$transaction(async tx=>{await tx.userCanteen.deleteMany({where:{userId:manager.id}});await tx.userCanteen.create({data:{userId:manager.id,canteenId:canteen.id}});await tx.canteen.update({where:{id:canteen.id},data:{managerUserId:manager.id,contactPerson:manager.name,email:manager.email}})});
  const imported=await importClientWorkbooks({adminId:admin.id,canteenId:canteen.id});
  logs.info({adminEmail,managerEmail,canteenCode:seededCode,imported:imported.counts},'Krishna Facility bootstrap seed complete');
  if(env.nodeEnv!=='production') console.log(`Seed credentials: admin=${adminEmail}; manager=${managerEmail}. Passwords come from SEED_ADMIN_PASSWORD / SEED_MANAGER_PASSWORD and the manager must change the temporary password on first login.`);
} catch (error) {
  logs.error({code:error.code,message:error.message,detail:error.detail,table:error.table,column:error.column},'Krishna Facility bootstrap seed failed');throw error;
} finally {await disconnectDB();}
