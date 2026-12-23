require("dotenv").config();

const { startCluster } = require("./services/clusterManager");

if (!startCluster()) {
  require("./index").startServer();
}
