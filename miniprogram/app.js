const config = require('./config');
App({
  onLaunch() {
    if (!config.demo && wx.cloud) wx.cloud.init({ env: config.envId, traceUser: false });
  },
});
