// Tests run inside Canopy inherit its CANOPY_* paths, which point at real config and data.
for (const k of Object.keys(process.env)) if (/^(CANOPY|AGENT_WATCH)_/.test(k)) delete process.env[k];
