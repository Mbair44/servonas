import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const read=(file:string)=>readFileSync(new URL(`../${file}`,import.meta.url),"utf8");
const editor=read("components/RentalPackageEditor.tsx"),admin=read("components/RentalPackageAdmin.tsx");
test("reusable package editor uses canonical mutations without navigation",()=>{assert.match(editor,/mutateBundle/);assert.match(editor,/mutatePackageStatus/);assert.match(editor,/mutatePackagePresentation/);assert.doesNotMatch(editor,/redirect\(|router\.push|window\.location/);});
test("package editor supports component quantities, pricing, and guarded saves",()=>{assert.match(editor,/setRows/);assert.match(editor,/retail=numericRows\.reduce/);assert.match(editor,/savings=Math\.max/);assert.match(editor,/disabled=\{pending\|\|!name\|\|!rows\.length\|\|!quantitiesValid\|\|uploading/);assert.match(editor,/Discard unsaved package changes/);});
test("component quantities retain raw edit text and validate before saving",()=>{assert.match(editor,/type ComponentRow=\{id:string;quantity:string\}/);assert.match(editor,/const quantityValue=.*Number\(value\)>0/);assert.match(editor,/value=\{row\.quantity\}/);assert.match(editor,/quantity:event\.target\.value/);assert.match(editor,/Each included product quantity must be a positive whole number\./);assert.match(editor,/!quantitiesValid/);assert.match(editor,/items:numericRows\.map/);assert.match(editor,/rows=\{numericRows\}/);assert.doesNotMatch(editor,/Math\.max\(1,Number\(event\.target\.value\)\|\|1\)/);});
test("marketing page uses one shared editor implementation",()=>{assert.match(admin,/RentalPackageEditor/);assert.match(admin,/mutateDuplicateBundle/);});
