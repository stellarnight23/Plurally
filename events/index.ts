import { Client, GatewayIntentBits, Collection, Events, REST, Routes, type ChatInputCommandInteraction, type SlashCommandBuilder } from "discord.js";
import { fileURLToPath, pathToFileURL } from "node:url";
import { connectToMongoDB } from "./mongodb";
import { setupProxyEvent } from "./proxy.ts";
import { handleProxyTokenModal, restoreUserProxyBots } from "./userproxies";
import dotenv from "dotenv";
import path from "node:path";
import fs from "node:fs";
dotenv.config({ path: "token.env" });
const TOKEN = process.env.DISCORD_TOKEN;
const clientId = process.env.clientID;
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
await restoreUserProxyBots();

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
    if (interaction.isModalSubmit() && interaction.customId.startsWith("createuserproxy:")) {
        await handleProxyTokenModal(interaction);
        return;
    }

    if (interaction.isAutocomplete()) {
        if (
            interaction.commandName !== 'autoproxy' &&
            interaction.commandName !== 'viewmember' &&
            interaction.commandName !== 'createuserproxy'&&
            interaction.commandName !== 'editmember' &&
            interaction.commandName !== 'deletemember'&&
            interaction.commandName !== 'deletesystem' &&
            interaction.commandName !== 'editsystem' &&
            interaction.commandName !== 'viewsystem' &&
            interaction.commandName !== 'deleteuserproxy'
        ) return;

        let choices: { name: string; value: string }[] = [];
        try {
            const mongoClient = await connectToMongoDB();
            if (!mongoClient) throw new Error("Failed to connect to MongoDB");

            const db = mongoClient.db("plurally");
            const focused = interaction.options.getFocused(true);
            const search = String(focused.value).toLowerCase();

            if (interaction.commandName === "deleteuserproxy" && focused.name === "proxy") {
                const proxies = await db.collection("userproxies")
                    .find<{ botId: string; memberUsername: string }>({ ownerId: interaction.user.id })
                    .toArray();
                choices = proxies
                    .filter(proxy =>
                        `${proxy.memberUsername} ${proxy.botId}`.toLowerCase().includes(search)
                    )
                    .slice(0, 25)
                    .map(proxy => ({
                        name: `${proxy.memberUsername} (${proxy.botId})`.slice(0, 100),
                        value: proxy.botId
                    }));
            } else if (
                focused.name === "system" &&
                (interaction.commandName === "deletesystem" ||
                    interaction.commandName === "editsystem" ||
                    interaction.commandName === "viewsystem")
            ) {
                const system = await db.collection("systems").findOne<{
                    systemID: string;
                    system?: { name?: string };
                }>({ userId: interaction.user.id });
                const systemName = system?.system?.name;

                if (systemName && systemName.toLowerCase().includes(search)) {
                    choices = [{ name: systemName.slice(0, 100), value: interaction.user.id }];
                }
            } else {
                const system = await db.collection("systems").findOne<{ systemID: string }>({
                    userId: interaction.user.id
                });
                if (system) {
                    const escapedSearch = search.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                    const members = await db.collection("members")
                        .find<{ username: string }>({
                            systemID: system.systemID,
                            username: { $regex: escapedSearch, $options: "i" }
                        })
                        .limit(25)
                        .toArray();

                    choices = members.map(member => ({ name: member.username, value: member.username }));
                }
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
    console.log(`Refreshing ${commandModules.length} application (/) commands.`);
    await rest.put(Routes.applicationCommands(clientId), {
        body: commandModules.map(command => command.data.toJSON())
    });
    console.log(`Successfully reloaded ${commandModules.length} application (/) commands.`);
} catch (err) {
    console.error("Failed to load or register application commands:", err);
}

client.login(TOKEN);