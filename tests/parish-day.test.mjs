import {test} from "node:test";
import assert from "node:assert/strict";
import {expiry,parishDay,attendance} from "../src/lib/parish-time.ts";
test("el vencimiento conserva fecha de Tijuana incluso al cambiar de horario",()=>{
 for(const d of ["2026-12-30","2027-03-14","2027-11-07","2027-07-01","2028-02-29"]){
 assert.equal(parishDay(expiry(d)),d);
 assert.notEqual(parishDay(new Date(Date.parse(expiry(d))+1000)),d);
 }
});
test("asistencia sin faltas justificadas ni pendientes",()=>{
 const skip=[{status:"absent",is_justified:true},{status:"pending",is_justified:false}];
 assert.equal(attendance(skip).attendancePercent,null);
 assert.equal(attendance([...skip,{status:"present"},{status:"absent"}]).attendancePercent,50);
});
