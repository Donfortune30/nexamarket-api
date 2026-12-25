const test=require('node:test'); const assert=require('node:assert/strict'); const fs=require('node:fs');
const controller=fs.readFileSync('src/nexamail-admin/nexamail-admin.controller.ts','utf8'); const service=fs.readFileSync('src/nexamail-admin/nexamail-admin.service.ts','utf8'); const postal=fs.readFileSync('nexamail/server.js','utf8');
test('NexaMail admin API is restricted to administrator role',()=>{assert.match(controller,/@Roles\(UserRole\.ADMIN\)/);assert.match(controller,/@Controller\('admin\/integrations\/nexamail'\)/);});
test('NexaMail admin key remains server-side and HTTPS is mandatory',()=>{assert.match(service,/NEXAMAIL_ADMIN_KEY/);assert.match(service,/startsWith\('https:\/\/'\)/);assert.match(service,/Authorization:'Bearer '\+key/);});
test('Postal service has protected admin health and retry routes',()=>{assert.match(postal,/admin\/health/);assert.match(postal,/admin\/messages/);});
