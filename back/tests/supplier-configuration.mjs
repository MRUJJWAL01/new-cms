import assert from 'node:assert/strict';
import fs from 'node:fs';

const logs=console;
try {
 const backendSource=fs.readFileSync(new URL('../src/utils/supplierValidation.js',import.meta.url),'utf8');
 const frontendSource=fs.readFileSync(new URL('../../../frontend/src/utils/supplierValidation.js',import.meta.url),'utf8');
 assert.equal(frontendSource,backendSource);

 const {validGstin,supplierErrors,normalizeSupplier}=await import('../src/utils/supplierValidation.js');
 const good={name:' Ujjwal Supplier ',phone:'+919876543210',email:'supplier@example.com',address:'Office 12',city:'Mumbai',state:'Maharashtra',pincode:'400001',gstNumber:'27AAPFU0939F1ZV',status:'ACTIVE'};
 assert.equal(validGstin(good.gstNumber),true);
 assert.equal(validGstin('27AAPFU0939F1ZA'),false);
 assert.deepEqual(supplierErrors(good),{});
 assert.equal(normalizeSupplier(good).phone,'9876543210');
 assert.equal(normalizeSupplier(good).gstNumber,good.gstNumber);
 assert.deepEqual(supplierErrors({name:'Non GST Supplier',phone:'9876543210',status:'ACTIVE'}),{});
 for(const patch of [{name:' '},{phone:'5123456789'},{email:'bad-email'},{pincode:'012345'},{state:'Unknown'},{status:'BLOCKED'},{company:'x'.repeat(121)}])assert.ok(Object.keys(supplierErrors({...good,...patch})).length);
 assert.equal(supplierErrors({...good,state:'Gujarat'}).gstNumber,'GSTIN state must match the supplier registered address state.');
 assert.equal(supplierErrors({...good,address:''}).address,'Required for the GST registered address.');

 const {createRepository}=await import('../src/db/repository.js');
 const {runWithCanteenScope}=await import('../src/db/canteenScope.js');
 const queries=[];
 const connection={query:async(sql,values=[])=>{queries.push({sql,values});return {rows:[],rowCount:0}}};
 const db=createRepository(connection);
 await runWithCanteenScope('canteen-a',()=>db.supplier.findMany({where:{status:'ACTIVE'}}));
 assert.doesNotMatch(queries.at(-1).sql,/SupplierCanteen/);
 assert.equal(queries.at(-1).values.includes('canteen-a'),false);
 await runWithCanteenScope('canteen-a',()=>db.supplierCanteen.findMany({where:{supplierId:'supplier-a'}}));
 assert.doesNotMatch(queries.at(-1).sql,/canteen-a/);
 assert.equal(queries.at(-1).values.includes('canteen-a'),false);
 const controller=fs.readFileSync(new URL('../src/controllers/supplierController.js',import.meta.url),'utf8');
 assert.match(controller,/Ignoring supplier canteen metadata/);
 assert.doesNotMatch(controller,/Only an admin can configure supplier canteen metadata/);
 logs.info('Supplier configuration checks passed');
} catch(error) {
 logs.error('Supplier configuration checks failed',error);
 process.exitCode=1;
}
