const {defineConfig,devices}=require('@playwright/test');
// CI installs branded Chrome for its production H.264/AAC media support.
const chromeChannel=process.env.CI?{channel:'chrome'}:{};
module.exports=defineConfig({
 testDir:'.',testMatch:'*.spec.js',timeout:90000,expect:{timeout:15000},workers:1,retries:0,
 reporter:'list',use:{baseURL:'http://127.0.0.1:8765',trace:'retain-on-failure',screenshot:'only-on-failure'},
 projects:[
 {name:'chromium',use:{...devices['Desktop Chrome'],...chromeChannel,launchOptions:{args:['--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']},viewport:{width:1440,height:900}}},
 {name:'firefox',use:{...devices['Desktop Firefox'],viewport:{width:1280,height:800}}},
 {name:'webkit',use:{...devices['iPhone 13']}},
 {name:'android',use:{...devices['Pixel 7'],...chromeChannel}}
 ]
});
