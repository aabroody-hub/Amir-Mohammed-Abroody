'use strict';
require('dotenv').config();
const fs=require('fs');
const path=require('path');
const {Pool}=require('pg');
if(!process.env.DATABASE_URL){console.error('DATABASE_URL is required');process.exit(1)}
const pool=new Pool({connectionString:process.env.DATABASE_URL,ssl:process.env.PGSSLMODE==='disable'?false:{rejectUnauthorized:false},max:2,connectionTimeoutMillis:15000});
(async()=>{
 try{
  const sql=fs.readFileSync(path.join(__dirname,'schema.sql'),'utf8');
  await pool.query(sql);
  console.log('Database schema and seed data applied successfully.');
 }catch(e){
  console.error('Database initialization failed:',e.message);
  process.exitCode=1;
 }finally{await pool.end()}
})();
