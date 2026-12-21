const express = require('express');
const { requireUser } = require('../auth');
const { randomTrack } = require('../spotify');

const router = express.Router();

router.get('/random', requireUser, async (_req, res) => {
  try {
    const track = await randomTrack();
    res.json({ track });
  } catch (err) {
    console.error('[spotify]', err);
    res.status(err.status || 500).json({ error: err.status ? err.message : 'Não foi possível escolher uma música.' });
  }
});

module.exports = router;
