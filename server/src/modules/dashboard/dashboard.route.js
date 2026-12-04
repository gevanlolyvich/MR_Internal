const router = require('express').Router();
const asyncHandler = require('../../utils/asyncHandler');
const { authenticate, authorize } = require('../../middlewares/auth');
const { getDashboard, getEventDetails } = require('./dashboard.service');

router.get(
  '/',
  authenticate,
  authorize('dashboard:view'),
  asyncHandler(async (req, res) => {
    const data = await getDashboard(req.user);
    res.json({ success: true, data });
  })
);

router.get(
  '/events',
  authenticate,
  authorize('dashboard:view'),
  asyncHandler(async (req, res) => {
    const data = await getEventDetails(req.user, {
      mode: req.query.mode,
      level: req.query.level,
      status: req.query.status,
    });
    res.json({ success: true, data });
  })
);

module.exports = router;
