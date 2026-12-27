import { chromium } from 'playwright'
import assert from 'node:assert/strict'
const origin='https://'+process.env.CODEX_PREVIEW_HOST
const backend='http://127.0.0.1:3000'
const browser=await chromium.launch({executablePath:'/usr/bin/chromium',args:['--no-sandbox']})
try {
 const p=await browser.newPage()
 p.setDefaultTimeout(5000)
 await p.route(origin+'/**',async route=>{
 const req=route.request()
 const response=await route.fetch({url:req.url().replace(origin,backend),headers:{...req.headers(),host:'127.0.0.1:3000'}})
 await route.fulfill({response})
 })
 await p.goto(origin)
 await p.getByText('Bengaluru').waitFor()
 await p.getByLabel('Message Genie').fill('What is 3 × 4?')
 await p.getByLabel('Send').click()
 await p.getByText('3 × 4 = 12',{exact:true}).waitFor()
 const denied=await p.request.post(backend+'/api/auth/guest',{headers:{origin:'https://other.invalid'},data:{}})
 assert.equal(denied.status(),403)
 console.log('Preview proxy simulation passed: page, guest, chat, cross-origin denial')
}finally{await browser.close()}
