const express = require('express');
const { requireUser } = require('../auth');
const { getDb } = require('../db');
const { nowIso } = require('../time');
const { rateLimit } = require('../security');
const { notifyAdmins } = require('../push');
const { natalEnabled } = require('../app-settings');
const { natalChoiceLabel } = require('../natal');

const router = express.Router();
const choiceLimit = rateLimit({ windowMs: 60 * 1000, max: 8, prefix: 'natal' });

router.post('/choice', requireUser, choiceLimit, async (req, res) => {
  try {
    if (!natalEnabled()) {
      return res.status(409).json({ error: 'A mensagem de Natal está desligada.' });
    }
    const choice = natalChoiceLabel(String(req.body?.choice || ''));
    if (!choice) {
      return res.status(400).json({ error: 'Escolha uma das duas respostas.' });
    }
    const chosenAt = nowIso();
    getDb()
      .prepare(
        `INSERT INTO natal_choices (user_id, choice, chosen_at) VALUES (?, ?, ?)
         ON CONFLICT(user_id) DO UPDATE SET choice = excluded.choice, chosen_at = excluded.chosen_at`
      )
      .run(req.user.id, choice, chosenAt);
    const body = `O @${req.user.username} escolheu “${choice}”.`;
    await notifyAdmins({ title: 'Lua', body, url: '/admin' });
    const io = req.app.get('io');
    if (io) {
      const admins = getDb().prepare("SELECT id FROM users WHERE role = 'admin'").all();
      admins.forEach((admin) => {
        io.to(`user:${admin.id}`).emit('natal:choice', {
          userId: req.user.id,
          username: req.user.username,
          choice,
          chosenAt,
          body,
        });
      });
    }
    res.json({ ok: true, choice, chosenAt });
  } catch (err) {
    console.error('[natal] choice', err);
    res.status(500).json({ error: 'Não foi possível guardar a escolha.' });
  }
});

module.exports = router;
