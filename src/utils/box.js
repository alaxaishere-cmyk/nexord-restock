'use strict';

/**
 * Container ("box") replies — the unified dark reference box that holds a
 * heading, separators, media and component rows in ONE bordered container.
 *
 * Auto path (all command replies):
 *   respond(interaction, { embeds: [...], components: [...], flags })
 *     → boxified container payload (state-aware reply/editReply; Ephemeral
 *       stripped on edits/plain targets, V2 retained on edits)
 *
 * Hand-crafted path (showpiece panels):
 *   box('Store').heading('👑 ...').rule().text(...).image('banner.png')
 *      .row(selectRow).payload()
 */

const {
  ContainerBuilder,
  TextDisplayBuilder,
  SeparatorBuilder,
  MediaGalleryBuilder,
  FileBuilder,
  SectionBuilder,
} = require('@discordjs/builders');
const { colors, DIVIDER, assetExists, assetFile } = require('./embeds');
const { MessageFlags } = require('discord.js');

/* ------------------------------------------------------------ internals */

function stripDividers(text) {
  return String(text || '')
    .split('\n')
    .filter((line) => line.trim() !== DIVIDER)
    .join('\n')
    .replace(/^\n+|\n+$/g, '');
}

function td(content) {
  return new TextDisplayBuilder().setContent(String(content));
}

/** Divider separator (builders default: divider=true, spacing=small). */
function ruleSep() {
  return new SeparatorBuilder();
}

/** Media gallery item — local assets use attachment://, external URLs pass as-is. */
function mediaGallery(fileName) {
  const raw = String(fileName);
  const url = /^https?:\/\//i.test(raw)
    ? raw
    : `attachment://${raw.replace(/^attachment:\/\//, '')}`;
  return new MediaGalleryBuilder({
    items: [{ media: { url } }],
  });
}

/* ------------------------------------------------- hand-crafted boxes */

class Box {
  constructor(system = 'System') {
    this.container = new ContainerBuilder().setAccentColor(colors.gold);
    this.files = [];
    this.system = system;
  }

  /** `## Heading` text display. */
  heading(title) {
    this.container.addTextDisplayComponents(td(`## ${title}`));
    return this;
  }

  /** Raw markdown block. */
  text(content) {
    this.container.addTextDisplayComponents(td(content));
    return this;
  }

  /** Set the container accent color (for brand-specific panels). */
  accent(color) {
    this.container.setAccentColor(color);
    return this;
  }

  /** Keep the container, but remove its colored side accent strip. */
  withoutAccent() {
    this.container.clearAccentColor();
    return this;
  }

  /** Text + button accessory row (Components V2 section, type 9). */
  section(content, button) {
    const section = new SectionBuilder()
      .addTextDisplayComponents(td(content))
      .setButtonAccessory(button);
    this.container.addSectionComponents(section);
    return this;
  }

  /** `> quoted` line. */
  quote(content) {
    return this.text(`> ${content}`);
  }

  /** Bold name + value block (field style). */
  line(name, value) {
    return this.text(`**${name}**\n${value}`);
  }

  /** Thin divider line. */
  rule() {
    this.container.addSeparatorComponents(ruleSep());
    return this;
  }

  /** Spacer without a line. */
  softRule() {
    this.container.addSeparatorComponents(new SeparatorBuilder().setDivider(false));
    return this;
  }

  /** Attach a local asset as an in-box banner (adds to payload files). */
  image(name) {
    if (name && assetExists(name)) {
      this.container.addMediaGalleryComponents(mediaGallery(name));
      this.files.push(assetFile(name));
    }
    return this;
  }

  /**
   * In-box file card (component type 13) — renders a clean attachment chip
   * instead of Discord's raw code preview (e.g. .html transcripts).
   * Accepts an AttachmentBuilder (auto-attached) or a bare filename already
   * present in payload files.
   */
  file(nameOrAttachment) {
    const att = nameOrAttachment;
    const name = typeof att === 'string' ? att : att && att.name;
    if (!name) return this;
    const url = `attachment://${String(name).replace(/^attachment:\/\//, '')}`;
    this.container.addFileComponents(new FileBuilder().setURL(url));
    if (att && typeof att !== 'string') this.files.push(att);
    return this;
  }

  /** Action row (buttons/selects) inside the box. */
  row(actionRow) {
    this.container.addActionRowComponents(actionRow);
    return this;
  }

  rows(...actionRows) {
    for (const r of actionRows.flat()) this.container.addActionRowComponents(r);
    return this;
  }

  /**
   * Final payload: { components: [container], files?, ...extra }.
   * v2ize() ensures IS_COMPONENTS_V2 is set — required for type-17 on the
   * wire (channel.send sites skip boxify, so the flag must live here).
   */
  payload(extra = {}) {
    const out = { components: [this.container], ...extra };
    if (this.files.length) out.files = [...(extra.files || []), ...this.files];
    else if (extra.files) out.files = extra.files;
    return v2ize(out);
  }
}

function box(system) {
  return new Box(system);
}

/* --------------------------------------------------- auto conversion */

/**
 * Containers are "components v2": the API REQUIRES MessageFlags.IsComponentsV2
 * (1 << 15) or it rejects type-17 with `must be one of (1,)`. v2 messages also
 * forbid `content` / `allowedMentions` — text lives in TextDisplays.
 */
function v2ize(out) {
  out.flags = (Number(out.flags) || 0) | MessageFlags.IsComponentsV2;
  delete out.content;
  delete out.allowedMentions;
  return out;
}

/**
 * Convert an embed-style payload into a container payload.
 * Content-only payloads (no embeds, no rows) pass through unchanged.
 *
 * @param {{embeds?: any[], components?: any[], files?: any[]}} payload
 */
function boxify(payload = {}) {
  const { embeds, components, files, ...rest } = payload;
  const embedList = Array.isArray(embeds) ? embeds : [];
  const rows = Array.isArray(components) ? components : [];
  if (!embedList.length && !rows.length) return payload;

  // Already a container payload (Box.payload()) — pass through, never re-wrap.
  if (!embedList.length && rows.length === 1) {
    const first = rows[0] && typeof rows[0].toJSON === 'function' ? rows[0].toJSON() : rows[0];
    if (first && first.type === 17) {
      const out = { components: rows, ...rest };
      if (Array.isArray(files) && files.length) out.files = files;
      return v2ize(out);
    }
  }

  const container = new ContainerBuilder().setAccentColor(colors.gold);
  const dropped = new Set(); // thumbnails are not rendered in boxes

  for (const raw of embedList) {
    const embed = raw && typeof raw.toJSON === 'function' ? raw.toJSON() : raw;
    if (!embed) continue;
    if (embed.color) container.setAccentColor(embed.color);

    if (embed.title) {
      container.addTextDisplayComponents(td(`## ${embed.title}`));
      container.addSeparatorComponents(ruleSep());
    }

    const desc = stripDividers(embed.description);
    if (desc) container.addTextDisplayComponents(td(desc));

    const fields = Array.isArray(embed.fields) ? embed.fields : [];
    if (fields.length) {
      if (embed.title || desc) container.addSeparatorComponents(ruleSep());
      let i = 0;
      while (i < fields.length) {
        if (fields[i].inline) {
          const group = [];
          while (i < fields.length && fields[i].inline) {
            group.push(fields[i]);
            i += 1;
          }
          container.addTextDisplayComponents(
            td(group.map((f) => `**${f.name}:** ${f.value}`).join(' '))
          );
        } else {
          const f = fields[i];
          i += 1;
          container.addTextDisplayComponents(td(`**${f.name}**\n${f.value}`));
        }
      }
    }

    if (embed.image && embed.image.url) {
      container.addSeparatorComponents(ruleSep());
      container.addMediaGalleryComponents(mediaGallery(embed.image.url));
    }
    if (embed.thumbnail && embed.thumbnail.url) {
      dropped.add(String(embed.thumbnail.url).replace(/^attachment:\/\//, ''));
    }
  }

  for (const row of rows) container.addActionRowComponents(row);

  const out = { components: [container], ...rest };
  if (Array.isArray(files) && files.length) {
    const kept = files.filter((f) => !(f && f.name && dropped.has(f.name)));
    if (kept.length) out.files = kept;
  }
  return v2ize(out);
}

/**
 * State-aware boxed reply: picks reply/editReply, strips Ephemeral when
 * editing or when the target is a plain message wrapper, and retains the
 * Components V2 flag required by container edits.
 */
function respond(target, payload = {}) {
  if (!payload || typeof payload !== 'object') return target.reply(payload);
  const boxed = boxify(payload);
  const isInteraction = Boolean(target && target.user && 'deferred' in target);

  if (!isInteraction) {
    const { flags, ephemeral, ...rest } = boxed;
    const hasContainer = Array.isArray(rest.components)
      && rest.components.some((c) => {
        const j = c && typeof c.toJSON === 'function' ? c.toJSON() : c;
        return j && j.type === 17;
      });
    // plain messages: carry only the v2 bit (ephemeral is meaningless here)
    return target.reply(hasContainer ? { ...rest, flags: MessageFlags.IsComponentsV2 } : rest);
  }
  if (target.deferred || target.replied) {
    const { flags, ephemeral, ...rest } = boxed;
    // Ephemeral is an interaction-reply-only flag. Components V2, on the
    // other hand, must remain on every edit or Discord rejects type-17
    // containers as though they were legacy action rows.
    const editFlags = (Number(flags) || 0) & ~MessageFlags.Ephemeral;
    return target.editReply(editFlags ? { ...rest, flags: editFlags } : rest);
  }
  return target.reply(boxed);
}

/**
 * Ephemeral "working…" container — the ACK-FIRST acknowledgement:
 * reply instantly (fresh reply carries the V2 flag reliably), do the slow
 * work, then editReply() the final box onto the same message.
 */
function loadingPayload(text = 'Hang tight while I set things up…') {
  return box('System')
    .heading('⏳ Nexcord - Working')
    .rule()
    .text(text)
    .payload({ flags: MessageFlags.Ephemeral | MessageFlags.IsComponentsV2 });
}

module.exports = { Box, box, boxify, respond, stripDividers, loadingPayload };
