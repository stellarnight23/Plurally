import { Client, GatewayIntentBits, Collection, Events, REST, Routes, type ChatInputCommandInteraction, type SlashCommandBuilder } from "discord.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import { connectToMongoDB } from "./mongodb";
import { setupProxyEvent } from "./proxy.ts";
import dotenv from "dotenv";
import path from "node:path";
import fs from "node:fs";
dotenv.config({ path: "token.env" });
const TOKEN = process.env.DISCORD_TOKEN;
const clientId = process.env.clientId;
if (!TOKEN) throw new Error("DISCORD_TOKEN is missing");
if (!clientId) throw new Error("clientId is missing");

const client = new Client({
    intents: [
        GatewayIntentBits.Guilds,
        GatewayIntentBits.GuildMessages,
        GatewayIntentBits.MessageContent
    ]
});

await setupProxyEvent(client);

type Command = {
    data: SlashCommandBuilder;
    execute: (interaction: ChatInputCommandInteraction) => Promise<void>;
};
const commands = new Collection<string, Command>();


try {
    client.once(Events.ClientReady, () => {
        console.log("You successfully logged in to Discord as " + client.user?.tag + "!");
    });
} catch (error) {
    console.error('Error occurred while setting up the client ready event:', error);
}

client.on(Events.InteractionCreate, async (interaction) => {
    if (interaction.isAutocomplete()) {
        if (interaction.commandName !== 'autoproxy' && interaction.commandName !== 'viewmember') return;

        let choices: { name: string; value: string }[] = [];
        try {
            const mongoClient = await connectToMongoDB();
            if (!mongoClient) throw new Error("Failed to connect to MongoDB");

            const db = mongoClient.db("plurally");
            const system = await db.collection("systems").findOne({ userId: interaction.user.id });
            if (system) {
                const focused = interaction.options.getFocused().toLowerCase();
                const escaped = focused.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

                const members = await db.collection("members")
                    .find<{ username: string }>({
                        systemID: system.systemID,
                        username: { $regex: escaped, $options: "i" }
                    })
                    .limit(25)
                    .toArray();

                choices = members.map(member => ({ name: member.username, value: member.username }));
            }
        } catch (error) {
            console.error('Failed to load autoproxy autocomplete options:', error);
        }

        try {
            await interaction.respond(choices);
        } catch (error) {
            console.error('Failed to respond to autoproxy autocomplete:', error);
        }
        return;
    }
    if (!interaction.isChatInputCommand()) return;
    commands.get(interaction.commandName)?.execute(interaction).catch((err) => {
        console.error(err);
        interaction.editReply({ content: 'There was an error while executing this command!' });
    });
});



try {
    const commandsPath = fileURLToPath(new URL("../commands/", import.meta.url));
    const commandModules: Command[] = [];
    for (const file of fs.readdirSync(commandsPath).filter(file => file.endsWith(".ts"))) {
        const filePath = path.join(commandsPath, file);
        const command: Partial<Command> = await import(pathToFileURL(filePath).href);
        if (
            !command.data ||
            typeof command.data.name !== "string" ||
            typeof command.data.toJSON !== "function" ||
            typeof command.execute !== "function"
        ) {
            console.warn(`Skipping ${file}: expected exports "data" and "execute".`);
            continue;
        }

        const validCommand: Command = { data: command.data, execute: command.execute };
        commands.set(validCommand.data.name, validCommand);
        commandModules.push(validCommand);
    }

    const rest = new REST().setToken(TOKEN);

    await rest.put(Routes.applicationCommands(clientId), {
        body: commandModules.map(command => command.data.toJSON())
    });

    (async () => {
        try {
            console.log(`Started refreshing ${commandModules.length} application (/) commands.`);
            console.log(`Successfully reloaded ${commandModules.length} application (/) commands.`);
        } catch (error) {
            console.error(error);
        }
    })();
} catch (err) {
    console.log(err);
}

client.login(TOKEN);