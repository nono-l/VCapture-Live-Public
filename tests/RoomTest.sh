#!/usr/bin/env bash
set -eu
cd "$(dirname "$0")"/..
d=build/room-test
mkdir -p "$d"
jar=build/android-json.jar
echo "dfb7bae2f404cfe0b72b4d23944698cb716b7665171812a0a4d0f5926c0fac79  $jar" | sha256sum -c -
java -jar build/ecj.jar -17 -proc:none -d "$d" -cp "$jar" app/src/main/java/online/vtuder/vcapture/{ShowroomPolicy,RoomInbox,MemoScroll,ListenerNames,RoomEvents,EventLog,RoomStream,StageUsers,RoomSocket,RoomGifts,GiftImages}.java tests/{StageUsersTest,ListenerTest,MemoTest,VisitTest,RoomTest,RoomEventsTest,ShowroomPolicyTest,GiftTest}.java
java -cp "$d:$jar" online.vtuder.vcapture.RoomTest "$@"
java -cp "$d:$jar" online.vtuder.vcapture.ShowroomPolicyTest
java -cp "$d:$jar" online.vtuder.vcapture.GiftTest "$@"

java -ea -cp "$d:$jar" online.vtuder.vcapture.VisitTest
java -ea -cp "$d:$jar" online.vtuder.vcapture.StageUsersTest
java -ea -cp "$d:$jar" online.vtuder.vcapture.ListenerTest
java -ea -cp "$d:$jar" online.vtuder.vcapture.MemoTest
