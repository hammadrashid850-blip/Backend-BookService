require('dotenv').config();
const app = require('./app');
const PORT = process.env.PORT || 5001;
const HOST = '0.0.0.0';

const startServer = async () => {
  app.listen(PORT, HOST, () => {
    console.log(`Shop & Worker Server Running on ${HOST}:${PORT}`);
    console.log(`Open: http://localhost:${PORT}`);
  });
};

startServer().catch((err) => {
  console.error('Failed to start Shop & Worker Server:', err.message);
  process.exit(1);
});