import { createCipheriv, createDecipheriv, randomBytes, randomUUID } from "node:crypto";
import {
    ActionRowBuilder,
    ApplicationIntegrationType,
    Client,
    Events,
    GatewayIntentBits,
    InteractionContextType,
    ModalBuilder,
    SlashCommandBuilder,
    TextInputBuilder,
    TextInputStyle,
    type ChatInputCommandInteraction,
    type ModalSubmitInteraction
} from "discord.js";
import { connectToMongoDB } from "./mongodb";


const PROXY_DESCRIPTION = "Send text through this connected bot.";
const MODAL_PREFIX = "createuserproxy:";
const TOKEN_FIELD_ID = "bot_token";
const connectedBots = new Map<string, Client>();

type StoredProxy = {
    botId: string;
    ownerId: string;
    systemId: string;
    memberUsername: string;
    ciphertext: string;
    iv: string;
    authTag: string;
    createdAt: Date;
    updatedAt: Date;
};

type PendingSetup = {
    ownerId: string;
    memberUsername: string;
    expiresAt: number;
};

const pendingSetups = new Map<string, PendingSetup>();

class ProxySetupError extends Error {}

const proxyCommand = new SlashCommandBuilder()
    .setName("proxy")
    .setDescription(PROXY_DESCRIPTION)
    .setIntegrationTypes(
        ApplicationIntegrationType.GuildInstall,
        ApplicationIntegrationType.UserInstall
    )
    .setContexts(
        InteractionContextType.BotDM,
        InteractionContextType.PrivateChannel
    )
    .addStringOption(option =>
        option.setName("message")
            .setDescription("The text to send.")
            .setRequired(true)
            .setMaxLength(2000)
    );

function getEncryptionKey(): Buffer {
    const value = process.env.PROXY_TOKEN_ENCRYPTION_KEY;
    if (!value || !/^[\da-fA-F]{64}$/.test(value)) {
        throw new ProxySetupError(
            "Proxy token encryption is not configured. Set PROXY_TOKEN_ENCRYPTION_KEY to a 64-character hex key."
        );
    }

    return Buffer.from(value, "hex");
}

function encryptToken(token: string, botId: string, key: Buffer) {
    const iv = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(botId));
    const ciphertext = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);

    return {
        ciphertext: ciphertext.toString("base64"),
        iv: iv.toString("hex"),
        authTag: cipher.getAuthTag().toString("hex")
    };
}

function decryptToken(proxy: StoredProxy, key: Buffer): string {
    const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(proxy.iv, "hex"));
    decipher.setAAD(Buffer.from(proxy.botId));
    decipher.setAuthTag(Buffer.from(proxy.authTag, "hex"));
    return Buffer.concat([
        decipher.update(Buffer.from(proxy.ciphertext, "base64")),
        decipher.final()
    ]).toString("utf8");
}

async function waitUntilReady(client: Client): Promise<void> {
    if (client.isReady()) return;
    await new Promise<void>(resolve => {
        client.once(Events.ClientReady, () => resolve());
    });
}

async function registerProxyCommand(client: Client, botId: string): Promise<void> {
    const application = client.application;
    if (!application) {
        throw new ProxySetupError("The connected bot application is unavailable.");
    }

    const registeredCommands = await application.commands.fetch();
    const existing = registeredCommands.find(command => command.name === "proxy");
    if (existing && existing.description !== PROXY_DESCRIPTION) {
        throw new ProxySetupError("The connected bot already has a different /proxy command.");
    }

    if (existing) {
        await application.commands.edit(existing.id, proxyCommand.toJSON());
    } else {
        await application.commands.create(proxyCommand.toJSON());
    }

    client.on(Events.InteractionCreate, async interaction => {
        if (!interaction.isChatInputCommand() || interaction.commandName !== "proxy") return;

        try {
            if (interaction.guildId) {
                await interaction.reply({
                    content: "Use /proxy in a DM with this bot.",
                    ephemeral: true
                });
                return;
            }

            await interaction.reply({
                content: interaction.options.getString("message", true)
            });
        } catch (error) {
            console.error(
                `Failed to handle /proxy for bot ${botId}:`,
                error instanceof Error ? error.message : "Unknown error"
            );
        }
    });

    console.log(`Registered DM-only /proxy for connected bot ${botId}.`);
}

async function startProxyBot(
    token: string,
    expectedBotId?: string,
    validateBot?: (botId: string) => Promise<void>
): Promise<{ client: Client; botId: string; tag: string }> {
    const client = new Client({ intents: [GatewayIntentBits.Guilds] });

    try {
        await client.login(token);
        await waitUntilReady(client);

        const botUser = client.user;
        if (!botUser || !botUser.bot) {
            throw new ProxySetupError("The token must belong to a Discord bot.");
        }
        if (expectedBotId && botUser.id !== expectedBotId) {
            throw new ProxySetupError("The saved token no longer matches its connected bot.");
        }

        await validateBot?.(botUser.id);
        if (connectedBots.has(botUser.id)) {
            throw new ProxySetupError("This bot is already connected.");
        }

        await registerProxyCommand(client, botUser.id);
        connectedBots.set(botUser.id, client);
        return { client, botId: botUser.id, tag: botUser.tag };
    } catch (error) {
        client.destroy();
        throw error;
    }
}

function stopProxyBot(botId: string): void {
    const client = connectedBots.get(botId);
    if (!client) return;

    connectedBots.delete(botId);
    client.destroy();
}

export async function deleteUserProxy(ownerId: string, botId: string): Promise<boolean> {
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB.");

    const collection = mongoClient.db("plurally").collection<StoredProxy>("userproxies");
    const proxy = await collection.findOne({ ownerId, botId });
    if (!proxy) return false;

    const botClient = connectedBots.get(botId);
    const application = botClient?.application;
    let commandDeleted = false;

    if (application) {
        const registeredCommands = await application.commands.fetch();
        const proxyCommandRegistration = registeredCommands.find(command => command.name === "proxy");
        if (proxyCommandRegistration) {
            await application.commands.delete(proxyCommandRegistration.id);
            commandDeleted = true;
        }
    }

    try {
        const result = await collection.deleteOne({ ownerId, botId });
        if (result.deletedCount === 0) {
            if (commandDeleted && application) {
                await application.commands.create(proxyCommand.toJSON());
            }
            return false;
        }
    } catch (error) {
        if (commandDeleted && application) {
            try {
                await application.commands.create(proxyCommand.toJSON());
            } catch (restoreError) {
                console.error(
                    `Failed to restore /proxy after deleting connection ${botId} failed:`,
                    restoreError instanceof Error ? restoreError.message : "Unknown error"
                );
            }
        }
        throw error;
    }

    stopProxyBot(botId);
    return true;
}

export async function showProxyTokenModal(
    interaction: ChatInputCommandInteraction,
    memberUsername: string
): Promise<void> {
    try {
        const now = Date.now();
        for (const [customId, pending] of pendingSetups) {
            if (pending.expiresAt <= now) pendingSetups.delete(customId);
        }

        const customId = `${MODAL_PREFIX}${randomUUID()}`;
        pendingSetups.set(customId, {
            ownerId: interaction.user.id,
            memberUsername,
            expiresAt: now + 10 * 60 * 1000
        });

        const modal = new ModalBuilder()
            .setCustomId(customId)
            .setTitle("Connect your Discord bot")
            .addComponents(
                new ActionRowBuilder<TextInputBuilder>().addComponents(
                    new TextInputBuilder()
                        .setCustomId(TOKEN_FIELD_ID)
                        .setLabel("Bot token")
                        .setStyle(TextInputStyle.Short)
                        .setRequired(true)
                        .setMaxLength(200)
                )
            );

        await interaction.showModal(modal);
    } catch (error) {
        const message = error instanceof ProxySetupError
            ? error.message
            : "Could not open the bot connection form.";
        await interaction.reply({ content: message, ephemeral: true });
    }
}

export async function handleProxyTokenModal(interaction: ModalSubmitInteraction): Promise<void> {
    const pending = pendingSetups.get(interaction.customId);
    if (!pending || pending.expiresAt <= Date.now()) {
        pendingSetups.delete(interaction.customId);
        await interaction.reply({
            content: "This connection form expired. Run /createuserproxy again.",
            ephemeral: true
        });
        return;
    }
    if (pending.ownerId !== interaction.user.id) {
        await interaction.reply({ content: "This form belongs to another user.", ephemeral: true });
        return;
    }
    pendingSetups.delete(interaction.customId);
    await interaction.deferReply({ ephemeral: true });

    try {
        const mongoClient = await connectToMongoDB();
        if (!mongoClient) throw new Error("Failed to connect to MongoDB.");

        const db = mongoClient.db("plurally");
        const system = await db.collection("systems")
            .findOne<{ systemID: string }>({ userId: interaction.user.id });
        if (!system) {
            await interaction.editReply("Create a system before connecting a proxy bot.");
            return;
        }

        const member = await db.collection("members").findOne<{ username: string }>({
            systemID: system.systemID,
            username: pending.memberUsername
        });
        if (!member) {
            await interaction.editReply("That member was not found in your system.");
            return;
        }

        const token = interaction.fields.getTextInputValue(TOKEN_FIELD_ID).trim();
        const key = getEncryptionKey();
        const collection = db.collection<StoredProxy>("userproxies");

        const connected = await startProxyBot(token, undefined, async botId => {
            const existing = await collection.findOne({ botId });
            if (existing && existing.ownerId !== interaction.user.id) {
                throw new ProxySetupError("That bot is already connected to another Plurally user.");
            }
        });

        try {
            const encrypted = encryptToken(token, connected.botId, key);
            await collection.updateOne(
                { botId: connected.botId },
                {
                    $set: {
                        ownerId: interaction.user.id,
                        systemId: system.systemID,
                        memberUsername: member.username,
                        ...encrypted,
                        updatedAt: new Date()
                    },
                    $setOnInsert: { createdAt: new Date() }
                },
                { upsert: true }
            );
        } catch (error) {
            stopProxyBot(connected.botId);
            throw error;
        }

        await interaction.editReply(
            `Connected to ${connected.tag}. Use /proxy in a DM with that bot.`
        );
    } catch (error) {
        console.error(
            "Failed to connect or save a user proxy:",
            error instanceof Error ? error.message : "Unknown error"
        );
        const message = error instanceof ProxySetupError
            ? error.message
            : "Could not connect the bot or register /proxy. Check the bot token and server logs.";
        await interaction.editReply(message);
    }
}

export async function restoreUserProxyBots(): Promise<void> {
    const mongoClient = await connectToMongoDB();
    if (!mongoClient) throw new Error("Failed to connect to MongoDB.");

    const collection = mongoClient.db("plurally").collection<StoredProxy>("userproxies");
    const proxies = await collection.find().toArray();
    if (proxies.length === 0) return;

    const key = getEncryptionKey();
    for (const proxy of proxies) {
        try {
            const token = decryptToken(proxy, key);
            await startProxyBot(token, proxy.botId);
            console.log(`Restored proxy bot ${proxy.botId}.`);
        } catch (error) {
            console.error(
                `Failed to restore proxy bot ${proxy.botId}:`,
                error instanceof Error ? error.message : "Unknown error"
            );
        }
    }
}
