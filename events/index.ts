import { ActionRowBuilder, Client, GatewayIntentBits, Collection, EmbedBuilder, Events, ModalBuilder, REST, Routes, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle, type ChatInputCommandInteraction, type SlashCommandBuilder } from "discord.js";
import { ObjectId } from "mongodb";
import { fileURLToPath, pathToFileURL } from "node:url";
import { connectToMongoDB } from "./mongodb";
import { invalidateProxyCache, setupProxyEvent } from "./proxy.ts";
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

const createMemberModal = () => new ModalBuilder()
    .setCustomId("dashboard_create_member")
    .setTitle("Create Member")
    .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
                .setCustomId("member_username")
                .setLabel("Username")
                .setStyle(TextInputStyle.Short)
                .setMaxLength(100)
                .setRequired(true)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
                .setCustomId("member_displayname")
                .setLabel("Display name")
                .setStyle(TextInputStyle.Short)
                .setMaxLength(100)
                .setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
                .setCustomId("member_avatar_url")
                .setLabel("Avatar URL (HTTPS)")
                .setStyle(TextInputStyle.Short)
                .setMaxLength(1000)
                .setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
                .setCustomId("member_pronouns")
                .setLabel("Pronouns")
                .setStyle(TextInputStyle.Short)
                .setMaxLength(100)
                .setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
                .setCustomId("member_proxy_tags")
                .setLabel("Proxy tags (prefix, then suffix)")
                .setStyle(TextInputStyle.Paragraph)
                .setMaxLength(1000)
                .setRequired(false)
                .setPlaceholder("Prefix on first line\nSuffix on second line")
        )
    );

const createSubsystemModal = () => new ModalBuilder()
    .setCustomId("dashboard_create_subsystem")
    .setTitle("Create Subsystem")
    .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
                .setCustomId("subsystem_name")
                .setLabel("Subsystem name")
                .setStyle(TextInputStyle.Short)
                .setMaxLength(100)
                .setRequired(true)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
                .setCustomId("subsystem_description")
                .setLabel("Description")
                .setStyle(TextInputStyle.Paragraph)
                .setMaxLength(1000)
                .setRequired(false)
        ),
        new ActionRowBuilder<TextInputBuilder>().addComponents(
            new TextInputBuilder()
                .setCustomId("subsystem_icon_url")
                .setLabel("Icon URL (HTTPS)")
                .setStyle(TextInputStyle.Short)
                .setMaxLength(1000)
                .setRequired(false)
        )
    );

const isValidHttpsUrl = (value: string) => {
    try {
        return new URL(value).protocol === "https:";
    } catch {
        return false;
    }
};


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

    if (interaction.isModalSubmit() && interaction.customId === "dashboard_create_member") {
        await interaction.deferReply({ ephemeral: true });
        try {
            const username = interaction.fields.getTextInputValue("member_username").trim();
            const displayname = interaction.fields.getTextInputValue("member_displayname").trim();
            const avatarUrl = interaction.fields.getTextInputValue("member_avatar_url").trim();
            const pronouns = interaction.fields.getTextInputValue("member_pronouns").trim();
            const proxyTags = interaction.fields.getTextInputValue("member_proxy_tags").split(/\r?\n/);
            const proxytag1 = proxyTags[0]?.trim();
            const proxytag2 = proxyTags[1]?.trim();

            if (!username) {
                await interaction.editReply("A username is required.");
                return;
            }
            if (avatarUrl && !isValidHttpsUrl(avatarUrl)) {
                await interaction.editReply("Enter a valid HTTPS URL for the member avatar.");
                return;
            }

            const mongoClient = await connectToMongoDB();
            if (!mongoClient) throw new Error("Failed to connect to MongoDB");

            const db = mongoClient.db("plurally");
            const system = await db.collection("systems").findOne<{ systemID: string }>({
                userId: interaction.user.id
            });
            if (!system) {
                await interaction.editReply("Create a system before adding members.");
                return;
            }

            await db.collection("members").insertOne({
                systemID: system.systemID,
                alterID: `${interaction.user.id}-${username}`,
                username,
                displayname: displayname || null,
                avatarUrl: avatarUrl || null,
                pronouns: pronouns || null,
                proxytag1: proxytag1 || null,
                proxytag2: proxytag2 || null,
                autoproxy: false
            });
            invalidateProxyCache(interaction.user.id);
            await interaction.editReply(`Created member "${displayname || username}". Run \`/dashboard\` again to refresh the dashboard.`);
        } catch (error) {
            console.error("Failed to create member from dashboard:", error);
            await interaction.editReply("There was an error while creating the member.");
        }
        return;
    }

    if (interaction.isModalSubmit() && interaction.customId === "dashboard_create_subsystem") {
        await interaction.deferReply({ ephemeral: true });
        try {
            const name = interaction.fields.getTextInputValue("subsystem_name").trim();
            const description = interaction.fields.getTextInputValue("subsystem_description").trim();
            const iconUrl = interaction.fields.getTextInputValue("subsystem_icon_url").trim();

            if (!name) {
                await interaction.editReply("A subsystem name is required.");
                return;
            }
            if (iconUrl && !isValidHttpsUrl(iconUrl)) {
                await interaction.editReply("Enter a valid HTTPS URL for the subsystem icon.");
                return;
            }

            const mongoClient = await connectToMongoDB();
            if (!mongoClient) throw new Error("Failed to connect to MongoDB");

            const db = mongoClient.db("plurally");
            const system = await db.collection("systems").findOne<{ systemID: string }>({
                userId: interaction.user.id
            });
            if (!system) {
                await interaction.editReply("Create a system before adding subsystems.");
                return;
            }

            const systemID = `${interaction.user.id}${name}`;
            const existingSubsystem = await db.collection("subsystems").findOne({
                userId: interaction.user.id,
                systemID
            });
            if (existingSubsystem) {
                await interaction.editReply(`A subsystem named "${name}" already exists.`);
                return;
            }

            await db.collection("subsystems").insertOne({
                userId: interaction.user.id,
                systemID,
                system: {
                    name,
                    description: description || null,
                    icon: iconUrl ? { url: iconUrl } : null,
                    createdAt: new Date()
                },
                type: "subsystem"
            });
            await interaction.editReply(`Created subsystem "${name}". Run \`/dashboard\` again to refresh the dashboard.`);
        } catch (error) {
            console.error("Failed to create subsystem from dashboard:", error);
            await interaction.editReply("There was an error while creating the subsystem.");
        }
        return;
    }

    if (interaction.isModalSubmit() && interaction.customId === "dashboard_edit_system") {
        await interaction.deferReply({ ephemeral: true });
        try {
            const name = interaction.fields.getTextInputValue("system_name").trim();
            const description = interaction.fields.getTextInputValue("system_description").trim();
            const iconUrl = interaction.fields.getTextInputValue("system_icon_url").trim();
            const updates: {
                "system.name"?: string;
                "system.description"?: string;
                "system.icon"?: { url: string };
            } = {};

            if (name) updates["system.name"] = name;
            if (description) updates["system.description"] = description;
            if (iconUrl) {
                let parsedIconUrl: URL;
                try {
                    parsedIconUrl = new URL(iconUrl);
                } catch {
                    await interaction.editReply("Enter a valid HTTPS URL for the system icon.");
                    return;
                }
                if (parsedIconUrl.protocol !== "https:") {
                    await interaction.editReply("Icon URLs must use HTTPS.");
                    return;
                }
                updates["system.icon"] = { url: parsedIconUrl.toString() };
            }

            if (Object.keys(updates).length === 0) {
                await interaction.editReply("Enter at least one setting to update.");
                return;
            }

            const mongoClient = await connectToMongoDB();
            if (!mongoClient) throw new Error("Failed to connect to MongoDB");

            const result = await mongoClient.db("plurally").collection("systems").updateOne(
                { userId: interaction.user.id },
                { $set: updates }
            );
            if (result.matchedCount === 0) {
                await interaction.editReply("No system found for this user.");
                return;
            }

            await interaction.editReply("System settings updated. Run `/dashboard` again to refresh the dashboard.");
        } catch (error) {
            console.error("Failed to update system from dashboard:", error);
            await interaction.editReply("There was an error while updating your system.");
        }
        return;
    }

    if (
        interaction.isStringSelectMenu() &&
        [
            "dashboard_menu",
            "dashboard_member_menu",
            "dashboard_member_list",
            "dashboard_member_detail",
            "dashboard_subsystems_menu"
        ].includes(interaction.customId)
    ) {
        const selectedOption = interaction.values[0];
        if (interaction.customId === "dashboard_menu" && selectedOption === "edit_system") {
            const modal = new ModalBuilder()
                .setCustomId("dashboard_edit_system")
                .setTitle("Edit System")
                .addComponents(
                    new ActionRowBuilder<TextInputBuilder>().addComponents(
                        new TextInputBuilder()
                            .setCustomId("system_name")
                            .setLabel("System name")
                            .setStyle(TextInputStyle.Short)
                            .setMaxLength(100)
                            .setRequired(false)
                            .setPlaceholder("Leave blank to keep the current name")
                    ),
                    new ActionRowBuilder<TextInputBuilder>().addComponents(
                        new TextInputBuilder()
                            .setCustomId("system_description")
                            .setLabel("System description")
                            .setStyle(TextInputStyle.Paragraph)
                            .setMaxLength(1000)
                            .setRequired(false)
                            .setPlaceholder("Leave blank to keep the current description")
                    ),
                    new ActionRowBuilder<TextInputBuilder>().addComponents(
                        new TextInputBuilder()
                            .setCustomId("system_icon_url")
                            .setLabel("System icon URL (HTTPS)")
                            .setStyle(TextInputStyle.Short)
                            .setMaxLength(1000)
                            .setRequired(false)
                            .setPlaceholder("Leave blank to keep the current icon")
                    )
                );
            await interaction.showModal(modal);
            return;
        }
        if (
            (interaction.customId === "dashboard_menu" || interaction.customId === "dashboard_member_list") &&
            selectedOption === "create_member"
        ) {
            await interaction.showModal(createMemberModal());
            return;
        }
        if (
            (interaction.customId === "dashboard_menu" || interaction.customId === "dashboard_subsystems_menu") &&
            selectedOption === "create_subsystem"
        ) {
            await interaction.showModal(createSubsystemModal());
            return;
        }

        await interaction.deferUpdate();
        const currentEmbed = interaction.message.embeds[0];

        if (!currentEmbed) {
            await interaction.followUp({ content: "The dashboard embed could not be found.", ephemeral: true });
            return;
        }

        const embed = EmbedBuilder.from(currentEmbed);
        const menu = StringSelectMenuBuilder.from(interaction.component);
        const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
        try {
            const mongoClient = await connectToMongoDB();
            if (!mongoClient) throw new Error("Failed to connect to MongoDB");

            const db = mongoClient.db("plurally");
            const system = await db.collection("systems").findOne<{
                systemID: string;
                system?: { name?: string; icon?: { url?: string } };
            }>({
                userId: interaction.user.id
            });
            if (!system) {
                await interaction.followUp({ content: "You do not have a system yet.", ephemeral: true });
                return;
            }

            type DashboardMember = {
                username: string;
                displayname?: string | null;
                avatarUrl?: string | null;
                pronouns?: string;
                autoproxy?: boolean;
                proxytag1?: string;
                proxytag2?: string;
            };
            const showDashboard = async () => {
                const subsystems = await db.collection("subsystems")
                    .find<{ system?: { name?: string } }>({ userId: interaction.user.id })
                    .toArray();
                const members = await db.collection("members")
                    .find<{ username?: string }>({ systemID: system.systemID })
                    .limit(25)
                    .toArray();
                const memberNames = members
                    .map(member => member.username)
                    .filter((username): username is string => Boolean(username));

                embed
                    .setTitle(`${system.system?.name ?? "System"} system`)
                    .setThumbnail(null)
                    .setImage(system.system?.icon?.url ?? null)
                    .setFields(
                        {
                            name: "Subsystems:",
                            value: subsystems.length
                                ? subsystems.map(subsystem => subsystem.system?.name ?? "Unnamed subsystem").join(", ")
                                : "No subsystems yet."
                        },
                        {
                            name: "Members:",
                            value: memberNames.length ? memberNames.join("\n") : "No members yet."
                        }
                    );
                menu
                    .setCustomId("dashboard_menu")
                    .setPlaceholder("Select an option")
                    .setOptions(
                        { label: "Manage Subsystems", value: "manage_subsystems" },
                        { label: "Manage members", value: "manage_members" },
                        { label: "Edit System", value: "edit_system" },
                        { label: "Create Member", value: "create_member" },
                        { label: "Create Subsystem", value: "create_subsystem" }
                    );
            };
            const showMemberList = async () => {
                const members = await db.collection("members")
                    .find<{ _id: ObjectId; username: string; displayname?: string | null }>({
                        systemID: system.systemID
                    })
                    .limit(23)
                    .toArray();
                const selectableMembers = members.filter(member =>
                    typeof member.username === "string" && member.username.trim().length > 0
                );
                embed
                    .setTitle("Manage Members")
                    .setThumbnail(null)
                    .setDescription("Here you can manage your members.")
                    .setFields({
                        name: "Members:",
                        value: selectableMembers.length
                            ? selectableMembers.map(member => member.displayname?.trim() || member.username).join("\n")
                            : "No members yet."
                    });
                menu
                    .setCustomId("dashboard_member_list")
                    .setPlaceholder("Select a member or go back")
                    .setOptions(
                        ...selectableMembers.map(member => ({
                            label: (member.displayname?.trim() || member.username).slice(0, 100),
                            value: member._id.toString()
                        })),
                        { label: "Create Member", value: "create_member" },
                        { label: "Back to Dashboard", value: "back_to_dashboard" }
                    );
            };

            if (
                interaction.customId === "dashboard_member_detail" &&
                selectedOption === "back_to_members"
            ) {
                await showMemberList();
            } else if (
                (interaction.customId === "dashboard_member_list" ||
                    interaction.customId === "dashboard_subsystems_menu") &&
                selectedOption === "back_to_dashboard"
            ) {
                await showDashboard();
            } else if (
                interaction.customId === "dashboard_member_menu" ||
                interaction.customId === "dashboard_member_list"
            ) {
                const member = interaction.customId === "dashboard_member_menu"
                    ? await db.collection("members").findOne<DashboardMember>({
                        systemID: system.systemID,
                        displayname: selectedOption
                    })
                    : ObjectId.isValid(selectedOption)
                        ? await db.collection("members").findOne<DashboardMember>({
                            _id: new ObjectId(selectedOption),
                            systemID: system.systemID
                        })
                        : null;
                if (!member) {
                    await interaction.followUp({
                        content: `Member ${selectedOption} not found in your system.`,
                        ephemeral: true
                    });
                    return;
                }

                const displayName = member.displayname?.trim() || member.username;
                embed
                    .setTitle(`Manage ${displayName}`)
                    .setThumbnail(member.avatarUrl ?? null)
                    .setDescription(`Here you can manage the member: ${displayName}`)
                    .setFields({
                        name: "Member Details:",
                        value: `Name: ${displayName}\nUsername: ${member.username}\nPronouns: ${member.pronouns || "Not specified"}\nAutoproxy: ${member.autoproxy ? "Enabled" : "Disabled"}\nProxy Tags: ${member.proxytag1 ?? "None"} ${member.proxytag2 ?? "None"}`
                    });
                menu
                    .setCustomId("dashboard_member_detail")
                    .setPlaceholder("Go back to members")
                    .setOptions({ label: "Back to Members", value: "back_to_members" });
            } else if (selectedOption === "manage_subsystems") {
                const subsystems = await db.collection("subsystems")
                    .find<{ system?: { name?: string } }>({ userId: interaction.user.id })
                    .toArray();
                embed
                    .setTitle("Manage Subsystems")
                    .setDescription("Here you can manage your subsystems.")
                    .setFields({
                        name: "Subsystems:",
                        value: subsystems.length
                            ? subsystems.map(subsystem => subsystem.system?.name ?? "Unnamed subsystem").join("\n")
                            : "No subsystems yet."
                    });
                menu
                    .setCustomId("dashboard_subsystems_menu")
                    .setPlaceholder("Manage subsystems")
                    .setOptions(
                        { label: "Create Subsystem", value: "create_subsystem" },
                        { label: "Back to Dashboard", value: "back_to_dashboard" }
                    );
            } else if (selectedOption === "manage_members") {
                await showMemberList();
            }

            await interaction.message.edit({ embeds: [embed], components: [row] });
        } catch (error) {
            console.error("Failed to handle dashboard menu selection:", error);
            await interaction.followUp({
                content: "There was an error while loading that dashboard option.",
                ephemeral: true
            });
        }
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
            interaction.commandName !== 'deleteuserproxy' &&
            interaction.commandName !== 'createmember' &&
            interaction.commandName !== 'export'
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
            } else if (interaction.commandName === "deletesystem" && focused.name === "system") {
                const system = await db.collection("systems").findOne<{
                    system?: { name?: string };
                }>({ userId: interaction.user.id });
                const subsystems = await db.collection("subsystems")
                    .find<{ systemID: string; system?: { name?: string } }>({ userId: interaction.user.id })
                    .toArray();
                const systemChoices = system?.system?.name
                    ? [{
                        name: `${system.system.name} (System)`.slice(0, 100),
                        value: interaction.user.id
                    }]
                    : [];
                const subsystemChoices = subsystems
                    .filter((subsystem: { systemID: string; system?: { name?: string } }) =>
                        subsystem.system?.name?.toLowerCase().includes(search)
                    )
                    .map((subsystem: { systemID: string; system?: { name?: string } }) => ({
                        name: `${subsystem.system?.name ?? "Unnamed subsystem"} (Subsystem)`.slice(0, 100),
                        value: `subsystem:${subsystem.systemID}`
                    }));
                choices = [
                    ...systemChoices.filter(choice => choice.name.toLowerCase().includes(search)),
                    ...subsystemChoices
                ].slice(0, 25);
            } else if (
                focused.name === "system" &&
                (interaction.commandName === "deletesystem" ||
                    interaction.commandName === "editsystem" ||
                    interaction.commandName === "viewsystem" ||
                    interaction.commandName === "createmember" ||
                    interaction.commandName === "export")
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