import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {packageImagePath} from "../lib/packageImage.ts";

test("image references are restricted to canonical tenant-owned display objects", () => {
 const host="https://example.test", prefix=host+"/storage/v1/object/public/inventory-images/";
 const path="tenant/12345678-1234-1234-1234-123456789abc/v1/display.webp";
 assert.equal(packageImagePath(prefix+path,"tenant",host),path);
 for(const invalid of [prefix+path+"?x",prefix+path.replace("tenant","other"),prefix+"tenant/../"+path,prefix+path.replace(".webp",".svg"),prefix.replace(host,"https://other.test")+path]) {
  assert.equal(packageImagePath(invalid,"tenant",host),null);
 }
});

test("image save wiring supports replacement, removal, retry and shared references", () => {
 const read=(file:string)=>readFileSync(new URL("../"+file,import.meta.url),"utf8");
 const editor=read("components/RentalPackageEditor.tsx");
 const actions=read("app/app/[businessSlug]/marketing/bundles/actions.ts");
 const migration=read("supabase/migrations/20261202000800_transactional_rental_package_admin.sql");
 assert.match(editor,/validateOptimizableImage/);
 assert.match(editor,/8\*1024\*1024/);
 assert.match(editor,/uploadToSignedUrl/);
 assert.match(editor,/setImageUrl\(null\)/);
 assert.match(editor,/savedId.current=result.bundleId/);
 assert.match(editor,/The image was not saved/);
 assert.match(actions,/packageImagePath\(imageUrl,context.business.id/);
 assert.match(migration,/image_url=case when p_input\?'imageUrl'/);
 assert.match(migration,/b.image_url,false,false/);
 assert.doesNotMatch(actions,/storage.*\.remove\(/);
});
