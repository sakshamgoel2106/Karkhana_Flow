const path = require('path');
require('dotenv').config({ path: path.join(__dirname, '../.env') });
const mongoose = require('mongoose');

async function clearDatabase() {
  try {
    if (mongoose.connection.readyState < 1) {
      await mongoose.connect(process.env.MONGO_URI);
    }
    const db = mongoose.connection.db;
    console.log(`Connected to: ${mongoose.connection.host}/${mongoose.connection.name}`);

    const collections = await db.listCollections().toArray();
    for (const col of collections) {
      if (col.name.startsWith('system.')) continue;
      const result = await db.collection(col.name).deleteMany({});
      console.log(`Cleared ${col.name}: ${result.deletedCount} document(s) deleted.`);
    }
  } catch (error) {
    console.error('Error clearing database:', error.message);
    process.exitCode = 1;
  } finally {
    await mongoose.disconnect();
  }
}

clearDatabase();
