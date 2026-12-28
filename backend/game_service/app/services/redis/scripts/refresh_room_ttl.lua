-- Restarts the expiry of a room, on all of its keys at once so that they never expire apart.
-- KEYS[1] = room:{room_id}
-- KEYS[2..] = the other keys of the room (the ones that do not exist are left alone)
-- ARGV[1] = TTL in seconds
--
-- Returns 1 = refreshed, 0 = the room no longer exists.

if redis.call("EXISTS", KEYS[1]) == 0 then
    return 0
end

for i = 1, #KEYS do
    redis.call("EXPIRE", KEYS[i], ARGV[1])
end

return 1
