import { MongoClient } from 'mongodb';
import dotenv from 'dotenv';
dotenv.config({ path: "token.env" });
const db_password = process.env.DB_PASSWORD;
if (!db_password) throw new Error("DB_PASSWORD is missing");
const client = new MongoClient(`mongodb+srv://SchoolLaptop:${encodeURIComponent(db_password)}@plurally.vuv0j5u.mongodb.net/`);
let connectionPromise: Promise<MongoClient | undefined> | undefined;

export function connectToMongoDB(): Promise<MongoClient | undefined> {
    if (!connectionPromise) {
        connectionPromise = client.connect()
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
    await client.close();
    connectionPromise = undefined;
}

