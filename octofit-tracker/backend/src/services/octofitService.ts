import mongoose from 'mongoose';
import { Activity, Team, User, Workout } from '../models/index.js';

function httpError(status: number, message: string) {
  return Object.assign(new Error(message), { status });
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

export async function listActivities() {
  return Activity.find().lean();
}

export async function createActivity(input: unknown) {
  if (!isObject(input)) throw httpError(400, 'Invalid activity');
  const { userId, teamId, type, minutes } = input;
  if (
    typeof userId !== 'string' ||
    typeof teamId !== 'string' ||
    typeof type !== 'string' ||
    typeof minutes !== 'number'
  ) throw httpError(400, 'Activity requires userId, teamId, type, and minutes');
  if (!mongoose.isValidObjectId(userId) || !mongoose.isValidObjectId(teamId)) {
    throw httpError(400, 'Invalid user or team ID');
  }
  if (minutes < 1) throw httpError(400, 'Minutes must be positive');
  const [user, team] = await Promise.all([User.findById(userId), Team.findById(teamId)]);
  if (!user) throw httpError(404, 'User not found');
  if (!team) throw httpError(404, 'Team not found');
  return (await Activity.create({
    user: user._id,
    team: team._id,
    type,
    minutes,
    points: minutes,
    occurredAt: new Date(),
  })).toObject();
}

export async function listTeams() {
  return Team.find().lean();
}

export async function createTeam(input: unknown) {
  if (!isObject(input)) throw httpError(400, 'Invalid team');
  if (typeof input.name !== 'string' || !input.name.trim()) throw httpError(400, 'Team name is required');
  if (typeof input.mascot !== 'string' || !input.mascot.trim()) throw httpError(400, 'Team mascot is required');
  const members = Array.isArray(input.members) ? input.members : [];
  if (members.some((member) => typeof member !== 'string' || !mongoose.isValidObjectId(member))) {
    throw httpError(400, 'Invalid team member ID');
  }
  const memberIds = members as string[];
  if (memberIds.length > 0) {
    const count = await User.countDocuments({ _id: { $in: memberIds } });
    if (count !== memberIds.length) throw httpError(400, 'One or more team members do not exist');
  }
  return (await Team.create({ name: input.name.trim(), mascot: input.mascot.trim(), members: memberIds })).toObject();
}

export async function getLeaderboard() {
  const totals = await Activity.aggregate([
    { $group: { _id: '$team', totalPoints: { $sum: '$points' } } },
  ]);
  const teams = await Team.find({ _id: { $in: totals.map((entry) => entry._id) } }).lean();
  const teamsById = new Map(teams.map((team) => [team._id.toString(), team]));
  return totals
    .map((entry) => ({
      teamName: teamsById.get(entry._id.toString())?.name ?? 'Unknown team',
      totalPoints: entry.totalPoints,
    }))
    .sort((a, b) => b.totalPoints - a.totalPoints || a.teamName.localeCompare(b.teamName))
    .map((entry, index) => ({ ...entry, rank: index + 1 }));
}

export async function suggestWorkouts(userEmail: string) {
  const user = await User.findOne({ email: userEmail.toLowerCase() }).lean();
  if (!user) throw httpError(404, 'User not found');
  const recentActivity = await Activity.findOne({ user: user._id }).sort({ occurredAt: -1 }).lean();
  const focus = recentActivity?.type === 'run'
    ? 'endurance'
    : recentActivity?.type ?? user.fitnessGoal;
  const workout = await Workout.findOne({
    focus: { $regex: new RegExp(`^${focus.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i') },
  }).lean();
  if (!workout) return [];
  const reason = recentActivity
    ? `Based on your recent ${recentActivity.type} activity and ${user.fitnessGoal} goal`
    : `Based on your ${user.fitnessGoal} fitness goal`;
  return [{ ...workout, reason }];
}

export { User };
