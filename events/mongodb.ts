import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';
dotenv.config({ path: "token.env" });
const mongoDb = new MongoClient(process.env.MONGO as string);
const db_password = process.env.DB_PASSWORD;
if (!db_password) throw new Error("DB_PASSWORD is missing");
let connectionPromise: Promise<MongoClient | undefined> | undefined;

export function connectToMongoDB(): Promise<MongoClient | undefined> {
    if (!connectionPromise) {
        connectionPromise = mongoDb.connect()
            .then(connectedClient => {
                console.log("You successfully connected to MongoDB!");
                return connectedClient;
            })
            .catch(err => {
                console.dir(err);
                connectionPromise = undefined;
                return undefined;
            });
    }
    return connectionPromise;
}
// Call this only when your application terminates
export async function disconnectFromMongoDB() {
    await mongoDb.close();
    connectionPromise = undefined;
}

