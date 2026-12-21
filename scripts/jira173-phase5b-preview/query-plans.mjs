import {PGlite} from "@electric-sql/pglite";
const db=new PGlite();
try{
  await db.exec(`
    create table bookings(id int primary key,business_id int not null,rental_starts_at timestamptz,rental_ends_at timestamptz);
    create table inventory_items(id int primary key,business_id int,name text);
    create table booking_items(id int primary key,booking_id int not null,inventory_item_id int,item_name_snapshot text);
    create table rental_operations(id int primary key,business_id int,booking_id int,status text);
    create index bookings_business_rental_interval_idx on bookings(business_id,rental_starts_at,rental_ends_at)
      where rental_starts_at is not null and rental_ends_at is not null;
    create index booking_items_booking_id_idx on booking_items(booking_id);
    create index booking_items_inventory_date_idx on booking_items(inventory_item_id);
    create index rental_operations_booking_idx on rental_operations(business_id,booking_id);
    insert into bookings select n,1+(n%10),timestamptz '2024-01-01' + n*interval '1 hour',
      timestamptz '2024-01-01' + n*interval '1 hour' + interval '8 hours' from generate_series(1,50000) n;
    insert into inventory_items select n,1+((n-1)%10),case when n<=10 then 'Water Slide' else 'Bounce House' end from generate_series(1,20) n;
    insert into booking_items select n*3+j,n,case when n%97=0 then 1+(n%10) else 11+(n%10) end,case when n%97=0 then 'Water Slide' else 'Bounce House' end
      from generate_series(1,50000) n cross join generate_series(1,3) j;
    insert into rental_operations select n,1+(n%10),n,'scheduled' from generate_series(1,50000) n;
    analyze;
  `);
  const cases={
    cursor:`select id,rental_starts_at from bookings where business_id=2 and rental_starts_at is not null
      and rental_ends_at is not null and (rental_starts_at,id)>(timestamptz '2028-01-01',10000)
      order by rental_starts_at,id limit 26`,
    overlap:`select id,rental_starts_at from bookings where business_id=2 and rental_starts_at is not null
      and (rental_ends_at>timestamptz '2028-01-01' or (rental_ends_at is null and rental_starts_at>=timestamptz '2028-01-01'))
      order by rental_starts_at,id limit 26`,
    equipment:`select b.id,b.rental_starts_at from bookings b where b.business_id=2 and b.rental_starts_at is not null
      and exists(select 1 from booking_items i join inventory_items v on v.id=i.inventory_item_id
        where i.booking_id=b.id and v.business_id=2 and v.name ilike '%Water Slide%')
      order by b.rental_starts_at,b.id limit 26`,
  };
  for(const [name,sql] of Object.entries(cases)){
    const result=await db.query("explain (analyze, buffers, format text) "+sql);
    console.log("\n"+name+"\n"+result.rows.map(r=>r["QUERY PLAN"]).join("\n"));
  }
}finally{await db.close();}
