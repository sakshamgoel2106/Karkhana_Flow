const path = require('path');
require('dotenv').config({ path: path.resolve(__dirname, '.env') });
const { validateConfig } = require('./config/env');
const app = require('./app');
const connectDB = require('./config/db');

validateConfig();

const PORT = process.env.PORT || 5000;

connectDB()
  .then(() => {
    app.listen(PORT, () => {
      console.log(`Server running in ${process.env.NODE_ENV || 'development'} mode on port ${PORT}`);
    });
  })
  .catch((err) => {
    console.error(`Server startup aborted: ${err.message}`);
    process.exit(1);
  });
