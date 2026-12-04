import {SlashCommandBuilder, type ChatInputCommandInteraction} from "discord.js";
import {connectToMongoDB} from "../events/mongodb";
import {invalidateProxyCache} from "../events/proxy";

export const data = new SlashCommandBuilder()
    .setName("editmember")
    .setDescription("Edit the member settings.")
    .addStringOption(option =>
        option.setName('member')
            .setAutocomplete(true)
            .setDescription('The member to edit.')
            .setRequired(true)
    )
    .addStringOption(option =>
        option.setName('username')
            .setDescription('The new username for the member.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('displayname')
            .setDescription('The new display name for the member.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('id')
            .setDescription('The member ID.')
            .setRequired(false)
    )
    .addAttachmentOption(option =>
        option.setName('pfp')
            .setDescription('The profile picture of the member to create.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('pronouns')
            .setDescription('The pronouns of the member to create.')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('proxytag1')
            .setDescription('The proxy tag of the member to create. (prefix, e.g {prefix}text')
            .setRequired(false)
    )
    .addStringOption(option =>
        option.setName('proxytag2')
            .setDescription('The proxy tag of the member to create. (suffix, e.g text{suffix})')
            .setRequired(false)
    );

    export const execute = async (interaction: ChatInputCommandInteraction) => {
        await interaction.deferReply({ ephemeral: true });
        const mongoClient = await connectToMongoDB();
        if (!mongoClient) throw new Error("Failed to connect to MongoDB");

        const db = mongoClient.db("plurally");
        const system = await db.collection("systems").findOne<{ systemID: string }>({
            userId: interaction.user.id
        });
        if (!system) {
            await interaction.editReply({ content: "You do not have a system yet." });
            return;
        }

        const memberName = interaction.options.getString("member", true);
        const member = await db.collection("members").findOne({
            systemID: system.systemID,
            username: memberName
        });
        if (!member) {
            await interaction.editReply({ content: `Member "${memberName}" not found in your system.` });
            return;
        }

        const updates: {
            username?: string;
            displayname?: string;
            alterID?: string;
            avatarUrl?: string;
            pronouns?: string;
            proxytag1?: string;
            proxytag2?: string;
        } = {};
        const username = interaction.options.getString("username");
        const displayname = interaction.options.getString("displayname");
        const id = interaction.options.getString("id");
        const pfp = interaction.options.getAttachment("pfp");
        const pronouns = interaction.options.getString("pronouns");
        const proxytag1 = interaction.options.getString("proxytag1");
        const proxytag2 = interaction.options.getString("proxytag2");

        if (username !== null) updates.username = username;
        if (displayname !== null) updates.displayname = displayname;
        if (id !== null) updates.alterID = `${interaction.user.id}-${id}`;
        if (pfp) updates.avatarUrl = pfp.url;
        if (pronouns !== null) updates.pronouns = pronouns;
        if (proxytag1 !== null) updates.proxytag1 = proxytag1;
        if (proxytag2 !== null) updates.proxytag2 = proxytag2;

        if (Object.keys(updates).length === 0) {
            await interaction.editReply({ content: "Provide at least one member setting to update." });
            return;
        }

        const result = await db.collection("members").updateOne(
            { _id: member._id, systemID: system.systemID },
            { $set: updates }
        );
        if (result.matchedCount === 0) {
            await interaction.editReply({ content: `Member "${memberName}" no longer exists in your system.` });
            return;
        }
        invalidateProxyCache(interaction.user.id);
        await interaction.editReply({ content: `Member settings updated!` });
    }