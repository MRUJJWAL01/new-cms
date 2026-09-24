// Kept identical in frontend and backend; checked by supplier regression tests.
export const states={'01':'Jammu and Kashmir','02':'Himachal Pradesh','03':'Punjab','04':'Chandigarh','05':'Uttarakhand','06':'Haryana','07':'Delhi','08':'Rajasthan','09':'Uttar Pradesh','10':'Bihar','11':'Sikkim','12':'Arunachal Pradesh','13':'Nagaland','14':'Manipur','15':'Mizoram','16':'Tripura','17':'Meghalaya','18':'Assam','19':'West Bengal','20':'Jharkhand','21':'Odisha','22':'Chhattisgarh','23':'Madhya Pradesh','24':'Gujarat','26':'Dadra and Nagar Haveli and Daman and Diu','27':'Maharashtra','29':'Karnataka','30':'Goa','31':'Lakshadweep','32':'Kerala','33':'Tamil Nadu','34':'Puducherry','35':'Andaman and Nicobar Islands','36':'Telangana','37':'Andhra Pradesh','38':'Ladakh'};
export const stateKey=value=>String(value||'').toLowerCase().replace(/&/g,'and').replace(/[^a-z]/g,'').replace('orissa','odisha').replace('pondicherry','puducherry');
export function validGstin(value){
 if(typeof value!=='string'||!/^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/.test(value)||!states[value.slice(0,2)])return false;
 const chars='0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ';let sum=0,factor=2;
 for(let i=13;i>=0;i--){const product=chars.indexOf(value[i])*factor;sum+=Math.floor(product/36)+product%36;factor=factor===2?1:2}
 return chars[(36-sum%36)%36]===value[14];
}
export function normalizeSupplier(value){const fields=['name','company','phone','email','address','city','state','pincode','gstNumber','status'];return Object.fromEntries(fields.filter(k=>value[k]!==undefined).map(k=>[k,typeof value[k]==='string'?(k==='gstNumber'?value[k].trim().toUpperCase():k==='phone'?value[k].trim().replace(/^\+91/,''):value[k].trim()):value[k]]))}
export function supplierErrors(input){
 const v=normalizeSupplier(input),errors={};
 for(const [k,min,max] of [['name',2,120],['company',0,120],['phone',10,10],['email',0,160],['address',0,300],['city',0,100],['state',0,100],['pincode',0,6],['gstNumber',0,15]]){if(typeof (v[k]??'')!=='string'||(v[k]||'').length<min||(v[k]||'').length>max)errors[k]='Enter '+min+' to '+max+' characters.'}
 if(!/^[6-9]\d{9}$/.test(v.phone||''))errors.phone='Enter a valid Indian mobile number (+91 optional).';
 if(v.email&&!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v.email))errors.email='Enter a valid email address.';
 if(v.pincode&&!/^[1-9]\d{5}$/.test(v.pincode))errors.pincode='Enter a six-digit pincode starting with 1-9.';
 if(v.state&&!Object.values(states).some(x=>stateKey(x)===stateKey(v.state)))errors.state='Select a valid state.';
 if(v.gstNumber){if(!validGstin(v.gstNumber))errors.gstNumber='Enter a valid GSTIN with a correct checksum.';else if(stateKey(states[v.gstNumber.slice(0,2)])!==stateKey(v.state))errors.gstNumber='GSTIN state must match the supplier registered address state.';for(const k of ['address','city','state','pincode'])if(!v[k])errors[k]='Required for the GST registered address.'}
 if(v.status!==undefined&&!['ACTIVE','INACTIVE'].includes(v.status))errors.status='Select a valid status.';
 return errors;
}
