"""Run the exact local Android DDL + bound queries in SQLite, including upgrades."""
import sqlite3, re, tempfile, os
from pathlib import Path
src=(Path(__file__).resolve().parents[1]/'app/src/main/java/online/vtuder/vcapture/ListenerHistory.java').read_text()
sql=dict(re.findall(r'private static final String (\w+)="(.*)";',src.replace('"+(PAGE+1)+"','51')))
with tempfile.TemporaryDirectory() as root:
    path=os.path.join(root,'profiles.db')
    db=sqlite3.connect(path)
    for key in ('CREATE','INDEX'):db.execute(sql[key])
    db.execute("INSERT INTO activity VALUES(1,'774','A',10,12,'visit','A','Aさんが初訪問',0)")
    db.execute("PRAGMA user_version=1")
    db.commit();db.close()
    db=sqlite3.connect(path)
    for key in ('GIFT_KEY','PROFILES','LAST'):db.execute(sql[key])
    db.execute("PRAGMA user_version=2")
    assert db.execute("SELECT body,gift_key FROM activity").fetchone()==('Aさんが初訪問','')
    db.execute("INSERT INTO profiles VALUES('774','自分用','private note',1)")
    db.commit();db.close()
    db=sqlite3.connect(path)
    db.execute(sql['ON_AIR'])
    db.execute('PRAGMA user_version=3')
    assert db.execute("SELECT alias,note,on_air FROM profiles").fetchone()==('自分用','private note',0)
    db.execute("UPDATE profiles SET on_air=1 WHERE uid='774'")
    db.executemany("INSERT INTO activity(uid,room,frame,at,kind,who,body,qty,gift_key) VALUES(?,?,?,?,?,?,?,?,?)",[
        ('774','A',10,13,'comment','A','初見です',0,''),
        ('774','A',10,14,'gift','A','花束',2,'12'),
        ('774','A',10,15,'gift','A','花束',3,'12'),
        ('774','A',20,25,'stage','B','B',0,''),
        ('774','C',20,27,'comment','B','こんにちは',0,''),
        ('775','A',10,14,'gift','A','花束',9,'12')])
    db.commit();db.close()
    db=sqlite3.connect(path)
    assert db.execute("SELECT alias,on_air FROM profiles WHERE uid='774'").fetchone()==('自分用',1)
    assert db.execute(sql['FRAMES'],('774',0)).fetchall()==[(20,'A',25,None,0,0,25),(20,'C',27,None,1,0,None),(10,'A',12,12,1,5,None)]
    details=db.execute(sql['DETAILS'],('774',10,'A',0)).fetchall()
    assert details[:2]==[(15,'gift','花束',3),(14,'gift','花束',2)]
    assert db.execute(sql['PEOPLE'],(0,)).fetchall()==[('775','A',7),('774','B',6)]
    db.execute("DELETE FROM activity WHERE uid=?",('774',))
    assert db.execute(sql['PEOPLE'],(0,)).fetchall()==[('775','A',7),('774','登録済み',None)]
    assert db.execute("SELECT alias,note FROM profiles").fetchone()==('自分用','private note')
    assert db.execute("PRAGMA integrity_check").fetchone()==('ok',)
    db.close()
print('PASS SQLite migration, persistence, frame/room separation, detail and summary, identity, deletion')
